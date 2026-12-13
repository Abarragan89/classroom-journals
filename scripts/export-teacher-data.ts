/**
 * Export one teacher's JotterBlog data so it can be sent back to them before the site closes.
 *
 * Usage (pass the PRODUCTION values explicitly; the script does not read .env):
 *
 *   DATABASE_URL="<production Neon URL>" ENCRYPTION_KEY="<production key>" \
 *     npx tsx scripts/export-teacher-data.ts teacher@school.org [output-folder]
 *
 * Writes to ./exports/<email>-<date>/ by default (exports/ is gitignored):
 *   README.txt      what each file is
 *   classes.csv     the teacher's classes
 *   roster.csv      students in each class (names decrypted, passwords NOT included)
 *   grades.csv      one row per student per blog/assessment: status, question score, rubric score, comment
 *   responses.csv   every question and answer, one row per question
 *   prompts.csv     the teacher's prompt library
 *   rubrics.json    the teacher's rubric templates
 *   writing/<class>/<student>.md   everything each student wrote, ready to hand to the student
 *
 * Read-only: the script never writes to the database.
 */
import fs from 'node:fs'
import path from 'node:path'

type Entry = { question?: string; answer?: string; score?: number; attachments?: string[] }

const PROMPT_TYPE_LABEL: Record<string, string> = { BLOG: 'Blog', ASSESSMENT: 'Assessment', QUIP: 'Quip' }
const STATUS_LABEL: Record<string, string> = { INCOMPLETE: 'In progress', COMPLETE: 'Submitted', RETURNED: 'Returned' }

function fail(message: string): never {
    console.error(`\n✖ ${message}\n`)
    process.exit(1)
}

// Quote every cell; neutralize leading characters spreadsheets treat as formulas.
function csvCell(value: unknown): string {
    let text = value === null || value === undefined ? '' : String(value)
    if (/^[=+@\t\r]/.test(text)) text = `'${text}`
    return `"${text.replace(/"/g, '""')}"`
}

function writeCsv(file: string, header: string[], rows: unknown[][]) {
    const lines = [header, ...rows].map(row => row.map(csvCell).join(','))
    // BOM so Excel opens accented characters and emoji correctly
    fs.writeFileSync(file, '﻿' + lines.join('\r\n') + '\r\n', 'utf8')
}

function safeName(text: string): string {
    const cleaned = text.replace(/[^\p{L}\p{N} _-]+/gu, '').trim().replace(/\s+/g, '-')
    return cleaned || 'unnamed'
}

function isoDate(date: Date | null | undefined): string {
    return date ? date.toISOString().slice(0, 10) : ''
}

function asEntries(json: unknown): Entry[] {
    return Array.isArray(json) ? (json as Entry[]) : []
}

// Same scoring as responseScore() in lib/utils.ts: each question is 0, 0.5 or 1.
function questionScore(entries: Entry[]): { score: string; percent: string } {
    if (entries.length === 0 || !entries.every(e => typeof e.score === 'number')) {
        return { score: 'Not graded', percent: '' }
    }
    const total = entries.reduce((sum, e) => sum + (e.score as number), 0)
    return { score: `${total} / ${entries.length}`, percent: `${Math.round((total / entries.length) * 100)}%` }
}

async function main() {
    const [email, outArg] = process.argv.slice(2)
    if (!email) fail('Usage: npx tsx scripts/export-teacher-data.ts teacher@school.org [output-folder]')

    for (const name of ['DATABASE_URL', 'ENCRYPTION_KEY']) {
        if (!process.env[name]) fail(`${name} is not set. Pass the production value on the command line.`)
    }

    let dbHost = ''
    try {
        dbHost = new URL(process.env.DATABASE_URL as string).host
    } catch {
        fail('DATABASE_URL is not a valid connection string.')
    }
    console.log(`Database: ${dbHost}  (check that this is the production host)`)

    // Imported only after the env check: both modules read their env vars when loaded.
    const { prisma } = await import('../db/prisma')
    const { decryptText } = await import('../lib/utils')

    const decrypt = (value: string | null, iv: string | null): string => {
        if (!value) return ''
        if (!iv) return value
        try {
            return decryptText(value, iv)
        } catch {
            return '[could not decrypt]'
        }
    }

    try {
        const teacher = await prisma.user.findFirst({
            where: { email: { equals: email.trim(), mode: 'insensitive' } },
            select: { id: true, name: true, iv: true, email: true },
        })
        if (!teacher) fail(`No account found for ${email}.`)

        const teacherName = decrypt(teacher.name, teacher.iv)
        if (teacherName === '[could not decrypt]') {
            fail('Could not decrypt the teacher\'s name. ENCRYPTION_KEY does not match this database.')
        }

        const memberships = await prisma.classUser.findMany({
            where: { userId: teacher.id, role: { in: ['TEACHER', 'CO_TEACHER'] } },
            select: {
                role: true,
                class: {
                    select: {
                        id: true, name: true, period: true, subject: true, grade: true, year: true, classCode: true,
                        users: {
                            where: { role: 'STUDENT' },
                            select: { user: { select: { id: true, name: true, username: true, iv: true } } },
                        },
                        PromptSession: {
                            orderBy: { assignedAt: 'asc' },
                            select: {
                                id: true, title: true, promptType: true, assignedAt: true,
                                responses: {
                                    select: {
                                        studentId: true, response: true, completionStatus: true, submittedAt: true,
                                        rubricGrades: {
                                            select: {
                                                totalScore: true, maxTotalScore: true, percentageScore: true,
                                                categories: true, comment: true,
                                                rubric: { select: { title: true } },
                                            },
                                        },
                                    },
                                },
                            },
                        },
                    },
                },
            },
        })

        const [prompts, rubrics] = await Promise.all([
            prisma.prompt.findMany({
                where: { teacherId: teacher.id },
                orderBy: { createdAt: 'asc' },
                select: { title: true, promptType: true, createdAt: true, questions: true, category: { select: { name: true } } },
            }),
            prisma.rubricTemplate.findMany({
                where: { teacherId: teacher.id },
                orderBy: { createdAt: 'asc' },
                select: { title: true, categories: true, createdAt: true },
            }),
        ])

        const outDir = path.resolve(outArg ?? path.join('exports', `${safeName(teacher.email ?? email)}-${isoDate(new Date())}`))
        fs.mkdirSync(path.join(outDir, 'writing'), { recursive: true })

        const classRows: unknown[][] = []
        const rosterRows: unknown[][] = []
        const gradeRows: unknown[][] = []
        const responseRows: unknown[][] = []
        let writingFiles = 0

        for (const { role, class: classroom } of memberships) {
            const classLabel = classroom.period ? `${classroom.name} (Period ${classroom.period})` : classroom.name
            const students = classroom.users
                .map(({ user }) => ({
                    id: user.id,
                    name: decrypt(user.name, user.iv),
                    username: decrypt(user.username, user.iv),
                }))
                .sort((a, b) => a.name.localeCompare(b.name))
            const studentById = new Map(students.map(s => [s.id, s]))

            classRows.push([
                classroom.name, classroom.period, classroom.subject, classroom.grade, classroom.year, classroom.classCode,
                role === 'TEACHER' ? 'Teacher' : 'Co-teacher', students.length, classroom.PromptSession.length,
            ])
            for (const s of students) rosterRows.push([classroom.name, classroom.period, s.name, s.username])

            // Markdown sections per student, written once all assignments are collected
            const writingByStudent = new Map<string, string[]>()

            for (const session of classroom.PromptSession) {
                const type = PROMPT_TYPE_LABEL[session.promptType] ?? session.promptType
                const responseByStudent = new Map(session.responses.map(r => [r.studentId, r]))

                // Gradebook: every student for every blog/assessment, including ones with no response
                if (session.promptType !== 'QUIP') {
                    for (const s of students) {
                        const r = responseByStudent.get(s.id)
                        const entries = asEntries(r?.response)
                        const { score, percent } = session.promptType === 'ASSESSMENT'
                            ? questionScore(entries)
                            : { score: '', percent: '' }
                        const rubric = r?.rubricGrades
                        const breakdown = rubric
                            ? (rubric.categories as { name: string; selectedScore: number; maxScore: number }[])
                                .map(c => `${c.name}: ${c.selectedScore}/${c.maxScore}`).join('; ')
                            : ''
                        gradeRows.push([
                            classroom.name, classroom.period, session.title, type, isoDate(session.assignedAt),
                            s.name, s.username,
                            r ? STATUS_LABEL[r.completionStatus] ?? r.completionStatus : 'Not started',
                            isoDate(r?.submittedAt),
                            score, percent,
                            rubric?.rubric.title ?? '',
                            rubric ? `${rubric.totalScore} / ${rubric.maxTotalScore}` : '',
                            rubric ? `${rubric.percentageScore}%` : '',
                            breakdown,
                            rubric?.comment ?? '',
                        ])
                    }
                }

                for (const r of session.responses) {
                    const student = studentById.get(r.studentId)
                    // Responses from students no longer on the roster are kept, labelled as such
                    const name = student?.name ?? '[removed from class]'
                    const username = student?.username ?? ''
                    const entries = asEntries(r.response)

                    entries.forEach((e, i) => {
                        responseRows.push([
                            classroom.name, classroom.period, session.title, type, name, username,
                            STATUS_LABEL[r.completionStatus] ?? r.completionStatus, isoDate(r.submittedAt),
                            i + 1, e.question ?? '', e.answer ?? '', typeof e.score === 'number' ? e.score : '',
                        ])
                    })

                    if (!student || entries.every(e => !e.answer?.trim())) continue

                    const lines: string[] = []
                    const submitted = r.submittedAt ? `, submitted ${isoDate(r.submittedAt)}` : ''
                    if (session.promptType === 'BLOG') {
                        // Blog responses are [body, title, cover photo URL]
                        const [body, title, cover] = entries
                        lines.push(`## ${title?.answer?.trim() || session.title}`, '', `*Blog for "${session.title}"${submitted}*`, '')
                        if (body?.answer) lines.push(body.answer.trim(), '')
                        if (cover?.answer) lines.push(`Cover photo: ${cover.answer}`, '')
                    } else {
                        lines.push(`## ${session.title}`, '', `*${type}${submitted}*`, '')
                        entries.forEach((e, i) => {
                            lines.push(`**${i + 1}. ${e.question ?? ''}**`, '', e.answer?.trim() || '_(no answer)_', '')
                        })
                    }
                    const sections = writingByStudent.get(student.id) ?? []
                    sections.push(lines.join('\n'))
                    writingByStudent.set(student.id, sections)
                }
            }

            const classDir = path.join(outDir, 'writing', safeName(classLabel))
            for (const [studentId, sections] of writingByStudent) {
                const s = studentById.get(studentId)!
                fs.mkdirSync(classDir, { recursive: true })
                const file = path.join(classDir, `${safeName(s.name)}-${safeName(s.username)}.md`)
                fs.writeFileSync(file, `# ${s.name} (${classLabel})\n\n${sections.join('\n---\n\n')}`, 'utf8')
                writingFiles++
            }
        }

        writeCsv(path.join(outDir, 'classes.csv'),
            ['Class', 'Period', 'Subject', 'Grade', 'School year', 'Class code', 'Your role', 'Students', 'Assignments'],
            classRows)
        writeCsv(path.join(outDir, 'roster.csv'), ['Class', 'Period', 'Student name', 'Username'], rosterRows)
        writeCsv(path.join(outDir, 'grades.csv'),
            ['Class', 'Period', 'Assignment', 'Type', 'Assigned', 'Student name', 'Username', 'Status', 'Submitted',
                'Question score', 'Question score %', 'Rubric', 'Rubric score', 'Rubric %', 'Rubric breakdown', 'Teacher comment'],
            gradeRows)
        writeCsv(path.join(outDir, 'responses.csv'),
            ['Class', 'Period', 'Assignment', 'Type', 'Student name', 'Username', 'Status', 'Submitted',
                'Question #', 'Question', 'Answer', 'Score (0, 0.5 or 1)'],
            responseRows)
        writeCsv(path.join(outDir, 'prompts.csv'), ['Title', 'Type', 'Category', 'Created', 'Questions'],
            prompts.map(p => [
                p.title, PROMPT_TYPE_LABEL[p.promptType] ?? p.promptType, p.category?.name ?? '', isoDate(p.createdAt),
                asEntries(p.questions).map((q, i) => `${i + 1}. ${q.question ?? ''}`).join('\n'),
            ]))
        fs.writeFileSync(path.join(outDir, 'rubrics.json'), JSON.stringify(rubrics, null, 2), 'utf8')
        fs.writeFileSync(path.join(outDir, 'README.txt'), [
            `JotterBlog data export for ${teacherName} (${teacher.email}), created ${isoDate(new Date())}.`,
            '',
            'classes.csv    Your classes',
            'roster.csv     Students in each class',
            'grades.csv     One row per student per blog or assessment: status, question score, rubric score and your comment',
            'responses.csv  Every question and answer, one row per question',
            'prompts.csv    Your prompt library',
            'rubrics.json   Your rubric templates',
            'writing/       One file per student with everything they wrote, which you can share with that student',
            '',
            'The .csv files open in Google Sheets or Excel. The writing files are plain text (Markdown) and open in any text editor or Google Docs.',
            'Image links (cover photos and attachments) will stop working when JotterBlog deletes its data.',
            '',
        ].join('\n'), 'utf8')

        console.log(`\nExported ${teacherName} <${teacher.email}>`)
        console.log(`  ${classRows.length} classes, ${rosterRows.length} roster rows, ${gradeRows.length} gradebook rows,`)
        console.log(`  ${responseRows.length} answers, ${writingFiles} student writing files, ${prompts.length} prompts, ${rubrics.length} rubrics`)
        console.log(`\n→ ${outDir}`)
        console.log('This folder contains student data. Delete it once the teacher has their copy.\n')
    } finally {
        await prisma.$disconnect()
    }
}

main().catch(error => {
    console.error(error)
    process.exit(1)
})
