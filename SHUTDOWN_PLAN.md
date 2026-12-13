# JotterBlog shutdown plan

**Site closes:** Friday, January 29, 2027
**All data deleted by:** Sunday, February 28, 2027

## Timeline

| Date | What happens | Email |
|---|---|---|
| Tue Dec 15, 2026 | Deploy the sign-up block, stop new payments, cancel and refund paid plans, send the announcement | Email 1 |
| Dec 15 – Jan 29 | Answer data requests with the export script | |
| Mon Jan 4, 2027 | Reminder (first week back from winter break for most teachers) | Email 2 |
| Fri Jan 22 | Final-week reminder | Email 3 |
| Fri Jan 29 | Site closes: replace it with a "closed" page and stop the worker | |
| By Sun Feb 28 | Delete all data everywhere, then destroy the keys | Email 4 |
| Until at least Feb 2028 | Keep the domain, the closed page and the support@ inbox | |

**Why January 29 and not January 1:** the Privacy Policy (§10) promises 30 days' email notice before deleting account data. Teachers are on winter break for about three weeks of any window that starts now, so January 29 gives them real school days to act.

## What your policies commit you to

This isn't legal advice. It's the careful version, sized for about 12 users.

- **Schools and teachers own all student data** (Privacy Policy §5). Give teachers a copy if they want one, then delete it.
- **Teachers can ask for their data at any time** (§11). The export script handles this.
- **30 days' email notice before deleting an account's data** (§10). It was written for inactive accounts, but it's the closest promise you've made about shutting down. Email 1 goes out 45 days before the site closes.
- **Policy changes are announced by email** (§12).
- Neither the Privacy Policy nor the Terms of Service mentions shutting down, so neither needs to change.

**Student and parent data requests go through the teacher.**
- **FERPA:** a parent's right to see records is against the school. JotterBlog is a vendor working for the school.
- **No way to verify:** students have no email address in the system, so you can't tell who is asking. Sending records to someone who only says they're a parent would be the privacy problem.
- **If a request reaches you directly:** reply that you'll send the data to the student's teacher, then do that.

**COPPA:** keep children's data only as long as you need it. Once the site closes you don't need it, so delete it rather than archive it. Don't keep a "just in case" backup.

**California SOPIPA** (your Terms pick California law): don't sell or hand over student data while winding down, for example by selling the app together with its database.

## Checklist

### Now: by Tuesday, December 15

- [x] **Close new sign-ups.** This is done in code but **not yet committed or deployed** (it's on `feature/rubric-uploads`):
  - `auth.ts`: a new `signIn` callback turns away Google and email (magic-link) sign-ins from anyone without an account. Students (class code and password) and existing teachers sign in as before.
  - `lib/actions/auth.action.ts`: the email form shows "JotterBlog is closing and isn't accepting new accounts…" instead of "Invalid email or password".
  - `app/sign-in/page.tsx`: shows the same message after a refused Google sign-in (`?error=AccessDenied`).
  - `app/sign-in/teacher-signin-card.tsx`: shows the closing date above the sign-in buttons.
  - Existing teachers can still add students to their rosters.
- [ ] **Deploy it and test.** Sign in with an existing teacher account (Google and email) and with a student account. Then try a new Google account and a new email address; both should be refused.
- [ ] **Stop new payments** in the Stripe dashboard:
  - Deactivate the three payment links (Standard, Premium and AI credits). These are `NEXT_PUBLIC_STANDARD_SUBSCRIPTION_LINK`, `NEXT_PUBLIC_PREMIUM_SUBSCRIPTION_LINK` and `NEXT_PUBLIC_AI_CREDITS_LINK`.
  - Archive the prices used by `/api/stripe/checkout`. An archived price can't be used for a new checkout.
- [ ] **Find paid users.** In Stripe, check active Subscriptions and recent Payments. You can cross-check in the Neon SQL editor on the **production** branch:
  ```sql
  SELECT email, "accountType", "subscriptionExpires", "purchasedCredits"
  FROM "User"
  WHERE "subscriptionId" IS NOT NULL OR "purchasedCredits" > 0;
  ```
- [ ] **Cancel and refund.**
  - Cancel each active subscription in Stripe.
  - Refund the unused months. Plans are annual: $19.99 Standard and $49.99 Premium.
  - Refund unused $5 credit packs. AI grading is already off, so credits can't be used anyway.
  - Cancelling makes the app's webhook send its usual "subscription cancelled" email, and the teacher keeps their plan's features until the site closes. Send Email 1 first so that email isn't a surprise.
- [ ] **Get the email list** from the Neon SQL editor on the production branch. Teachers are the only users with an email address:
  ```sql
  SELECT email FROM "User" WHERE email IS NOT NULL ORDER BY "createdAt";
  ```
- [ ] **Send Email 1** from support@jotterblog.com with every address in **BCC**. Keep the billing paragraph only if someone paid.

### December 15 to January 29: data requests

- [ ] For each request:
  - Run the export script (see [Exporting a teacher's data](#exporting-a-teachers-data)).
  - Send the teacher their copy.
  - Delete your copy.
  - Note the date.
- [ ] Forward parent and student requests to the teacher, and send the export to the teacher.
- [ ] Honor late requests that arrive before the data is deleted, even though the emails say January 29.
- [ ] Early deletion requests:
  - The teacher can use **Delete Account** in their account settings, which also deletes their classes and student accounts, or you can do it for them.
  - Offer them an export first.
- [ ] **Mon Jan 4:** send Email 2.
- [ ] **Fri Jan 22:** send Email 3.

### Friday, January 29: close the site

- [ ] Deploy a single "JotterBlog has closed" page in place of the app. Every route should serve it, and sign-in and the API routes should be off.
- [ ] Stop the worker container (`Dockerfile.worker`).
- [ ] In Google Cloud, delete the sign-in client (`AUTH_GOOGLE_ID`). This ends all access to Google Classroom.

### By Sunday, February 28: delete everything

Order matters. Keep `ENCRYPTION_KEY` until the database is gone, then destroy it. Without the key, any copy you missed stays scrambled.

- [ ] Handle any last data requests.
- [ ] **Neon:** delete the whole production **project**, not just the database. Deleting the project also removes its branches and restore history. If the development project has any real student data in it, delete that too.
- [ ] **S3:**
  - Empty and delete `jotter-blog-photos` (attachments, cover photos, avatars and rubric uploads) and `unfinished-pages-photos`.
  - Delete the AWS user and keys behind `AWS_S3_ACCESS_KEY_ID`.
- [ ] **Redis:** delete the instance, which holds the job queue data.
- [ ] **Stripe:**
  - Remove the webhook endpoint.
  - Delete the customer records if you like.
  - Stripe keeps the payment records the law requires, which is fine.
- [ ] **Revoke keys:** OpenAI, Google Imagen, the Stripe secret key, `METRICS_SECRET`, and Resend (after Email 4 is sent).
- [ ] **Hosting:** delete the app deployments and their environment variables, which hold the database URL and encryption key.
- [ ] **Your computer:**
  - Delete the `exports/` folder, any database dumps, and production values in `.env` files.
  - Delete `ENCRYPTION_KEY` from wherever you store it. Do this last.
- [ ] **Send Email 4.**

### Keep for at least a year

- [ ] **jotterblog.com**, renewed and serving the closed page. Teachers posted JotterBlog links in Google Classroom and on printed login sheets, and students have it bookmarked. If the domain lapses, anyone can buy it and put anything behind links that children will click.
- [ ] **support@jotterblog.com**, so late questions still reach you.

## Emails

Send each one from support@jotterblog.com with every recipient in BCC. They open with "Hi there," because a BCC email can't use names. If you send them one at a time, use the teacher's name instead.

### Email 1: Announcement (Tuesday, December 15, 2026)

**Subject:** JotterBlog is closing on January 29, 2027

Hi there,

I've decided to close JotterBlog. The site will stay open through **Friday, January 29, 2027**, and will shut down after that.

Thank you for trying JotterBlog with your students. Building it has been a real joy, and I'm grateful to everyone who gave it a chance.

**Before January 29, you can:**

- **Save student writing.** Students can sign in and copy their blogs and responses from their profile page into Google Docs or another platform. If you see your class before winter break, that's a good time to do it.
- **Record grades.** Scores and rubric grades are on each assignment's page, and you can print any response or save it as a PDF.
- **Get a copy of your data.** Reply to this email and I'll send you your classes, rosters and grades as spreadsheets, plus a file for each student with everything they wrote, which you can pass along to them. Please send requests by January 29.

**What happens to your data**

After the site closes, I'll permanently delete all accounts and data by February 28, 2027. That includes teacher and student accounts, writing, grades, rosters and uploaded files. None of it will be sold or given to anyone, and I'll email you when the deletion is done.

If you'd like your data deleted sooner, you can delete your account from your account settings, or reply and I'll do it for you. Grab a copy first if you want one.

If a parent or student asks for their data, please have them go through you. Forward the request to me and I'll get you what you need.

If you connected your Google account, you can remove JotterBlog's access any time at https://myaccount.google.com/permissions.

*[Only if anyone paid; otherwise delete this paragraph]* If you have a paid plan, I've cancelled it so you won't be charged again, and I'll refund the unused part, plus any unused AI credits, to your original payment method. You'll get an automatic cancellation notice from JotterBlog, and your plan's features stay on until the site closes.

Questions? Reply to this email or write to support@jotterblog.com.

Thank you again,
Anthony
JotterBlog

### Email 2: Reminder (Monday, January 4, 2027)

**Subject:** Reminder: JotterBlog closes on January 29

Hi there,

Welcome back from break. This is a quick reminder that JotterBlog closes on **Friday, January 29**, a little over three weeks from today.

If you'd like to keep anything, now is a good time:

- **Student writing:** students can sign in and copy their blogs and responses from their profile page.
- **Grades:** scores and rubric grades are on each assignment's page, and you can print any response or save it as a PDF.
- **A copy of your data:** reply to this email and I'll send you spreadsheets of your classes, rosters and grades, plus a file for each student with everything they wrote.

All accounts and data will be permanently deleted by February 28, 2027.

Thanks,
Anthony
JotterBlog

### Email 3: Final week (Friday, January 22, 2027)

**Subject:** One week left: JotterBlog closes Friday, January 29

Hi there,

JotterBlog closes one week from today, on **Friday, January 29**. After that, you and your students won't be able to sign in.

If you'd like a copy of your classes, rosters, grades and student writing, reply to this email by January 29 and I'll send it to you.

After the site closes, I'll permanently delete all accounts and data, and I'll email you once that's done. Deleted data can't be recovered.

Thank you for being part of JotterBlog.

Anthony
JotterBlog

### Email 4: Data deleted (after deletion, by Sunday, February 28, 2027)

**Subject:** Your JotterBlog data has been deleted

Hi there,

As promised, this is to confirm that JotterBlog's data has been permanently deleted. As of [date], all teacher and student accounts, student writing, grades, rosters and uploaded files have been removed from JotterBlog's database and file storage, including backups. None of it was sold or shared.

*[Only if anyone paid; otherwise delete this paragraph]* If you paid for a plan, Stripe, the payment processor, keeps its own record of that payment, as the law requires. That record contains no student information.

If you connected your Google account, you can confirm JotterBlog no longer has access at https://myaccount.google.com/permissions.

This inbox will stay open until [date], so feel free to reply with any questions.

Thank you again for using JotterBlog.

Anthony
JotterBlog

## Exporting a teacher's data

The script is `scripts/export-teacher-data.ts`. It only reads from the database and never writes to it. It was tested against the development database on December 13, 2026.

**Run it** from the repo root with the **production** values. The script doesn't read `.env`, so it can't use the development database by accident.

```bash
DATABASE_URL="<production Neon URL>" ENCRYPTION_KEY="<production encryption key>" \
  npx tsx scripts/export-teacher-data.ts teacher@school.org
```

- **Database check:** the script prints the database host first. Check that it's the production host.
- **Output:** files go to `exports/<email>-<date>/`, which is gitignored.
- **Wrong key:** if it says it can't decrypt the teacher's name, `ENCRYPTION_KEY` doesn't match that database.

**What's in the export**

| File | Contents |
|---|---|
| `classes.csv` | The teacher's classes, including ones they co-teach |
| `roster.csv` | Student names and usernames for each class, decrypted. **Passwords are not exported.** |
| `grades.csv` | One row per student per blog or assessment, including students who never started: status, question score, rubric score and breakdown, and the teacher's comment |
| `responses.csv` | Every question and answer, one row per question |
| `prompts.csv` | The teacher's prompt library |
| `rubrics.json` | The teacher's rubric templates |
| `writing/<class>/<student>.md` | Everything each student wrote, ready to forward to that student |
| `README.txt` | Explains the files to the teacher |

Not included:
- Classmates' comments on blogs, because they are other students' work.
- Images. The links in the files work until the S3 bucket is deleted.
- Student passwords.

**Send it**

1. Zip the folder.
2. Share it only with the teacher's account email address. Attach it to your reply to their request, or use a Google Drive link restricted to that address. Never use a public link.
3. Delete the folder and the zip from your computer.

**Script source.** The runnable copy is `scripts/export-teacher-data.ts`, and that's the file to edit.

```ts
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
```
