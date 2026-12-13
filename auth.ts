import NextAuth, { DefaultSession } from "next-auth";
import Resend from "next-auth/providers/resend";
import Google from "next-auth/providers/google";
import { PrismaAdapter } from "@auth/prisma-adapter";
import { prisma } from "@/db/prisma";
import CredentialsProvider from "next-auth/providers/credentials";
import { User } from "./types";
import { decryptText, encryptText } from "./lib/utils";
import crypto from 'crypto';
import { ClassUserRole } from "@prisma/client";
import { starterRubrics } from "./data/starterRubrics";

declare module "next-auth" {
    interface Session extends DefaultSession {
        accessToken?: string | unknown; // Extend session type to include accessToken
        refreshToken?: string | unknown; // Extend session type to include refreshToken
        refraccessTokenExpires?: string | unknown
        googleProviderId?: string | unknown
        iv?: Buffer | unknown
        username?: string
        classroomId?: string // Add classroomId to session
        teacherId?: string // Add teacherId to session
    }
    interface User {
        iv?: string;
        username?: string,
        role?: string,
        classroomId?: string // Add classroomId to user
        teacherId?: string // Add teacherId to user
        avatarURL?: string // Add avatarURL to user
        isAdmin?: boolean // Add isAdmin to user
    }
}

export const { handlers, auth, signIn, signOut } = NextAuth({
    events: {
        async createUser({ user }) {
            try {
                // Only seed teachers
                if (!user.id || !user.email) return;

                if (user.name === "NO_NAME") {
                    // If using magic link, set username to the part of their email before the @ and name to empty string, both encrypted
                    user.name = user.email.split("@")[0];
                    
                }
                const iv = crypto.randomBytes(16);
                const { encryptedData } = encryptText(user.name!, iv);

                const premiumExpiresAt = new Date('2026-07-14'); 
                // premiumExpiresAt.setDate(premiumExpiresAt.getDate() + 14);

                await prisma.user.update({
                    where: { id: user.id },
                    data: {
                        name: encryptedData,
                        username: encryptedData,
                        iv: iv.toString('hex'),
                        accountType: 'TRIAL',
                        subscriptionExpires: premiumExpiresAt
                    }
                });

                await prisma.rubricTemplate.createMany({
                    data: starterRubrics.map(r => ({
                        title: r.title,
                        categories: r.rubricData,
                        teacherId: user.id as string
                    }))
                });

            } catch (error) {
                console.error("createUser error:", error);
            }
        }
    },
    adapter: PrismaAdapter(prisma),
    trustHost: true,
    secret: process.env.AUTH_SECRET,
    providers: [
        Resend({
            apiKey: process.env.RESEND_API_KEY,
            from: `"JotterBlog" <${process.env.RESEND_ACCOUNT_EMAIL}>`
        }),
        Google({
            clientId: process.env.AUTH_GOOGLE_ID!,
            clientSecret: process.env.AUTH_GOOGLE_SECRET!,
            authorization: {
                params: {
                    prompt: "consent",
                    access_type: "offline",
                    response_type: "code",
                    scope: "openid email profile https://www.googleapis.com/auth/classroom.courses.readonly https://www.googleapis.com/auth/classroom.rosters.readonly"
                },
            },
        }),
        CredentialsProvider({
            name: "Student Login",
            credentials: {
                classCode: { label: "Class Code", type: "text" },
                password: { label: "Password", type: "password" },
            },
            async authorize(credentials) {

                const classCode = credentials?.classCode as string;
                const password = credentials?.password as string

                if (!classCode || !password) {
                    throw new Error("Missing class code or password.");
                }

                // Find the classroom by class code
                const classroom = await prisma.classroom.findUnique({
                    where: { classCode: classCode.trim() as string },
                    select: {
                        id: true,
                        users: {
                            where: {
                                role: ClassUserRole.STUDENT,
                            },
                            select: { userId: true }
                        },

                    }
                });

                // return if no classroom found
                if (!classroom) {
                    throw new Error("Classroom not found.");
                }

                // get all Student Ids
                const studentIds = classroom?.users.map(student => student.userId)
                const allStudents = await prisma.user.findMany({
                    where: { id: { in: studentIds } },
                    select: {
                        password: true,
                        username: true,
                        name: true,
                        id: true,
                        iv: true,
                        avatarURL: true,
                    }
                })

                // Find student within the class
                const loggedInStudent = allStudents.find(student => decryptText(student.password as string, student.iv as string) === password) as User

                if (!loggedInStudent) {
                    throw new Error("Invalid password or not a student in this class.");
                }

                // Attach the teacher ID
                const teacher = await prisma.classUser.findFirst({
                    where: {
                        classId: classroom.id,
                        role: ClassUserRole.TEACHER,
                    },
                    select: {
                        userId: true,
                    },
                })

                // if no teacher found, throw error
                if (!teacher) {
                    throw new Error("Teacher not found.");
                }

                return {
                    id: loggedInStudent.id,
                    name: loggedInStudent.name,
                    username: loggedInStudent.username,
                    avatarURL: loggedInStudent.avatarURL,
                    role: 'STUDENT',
                    classroomId: classroom.id,
                    iv: loggedInStudent.iv,
                    teacherId: teacher.userId
                };
            },
        }),
    ],
    pages: {
        signIn: '/sign-in',
        error: '/sign-in',
    },
    session: {
        strategy: 'jwt',
        maxAge: 30 * 24 * 60 * 60 // 30 days 
    },
    callbacks: {
        // JotterBlog is shutting down (closes Jan 29, 2027): no new teacher accounts.
        // Existing teachers can still sign in so they can save their data before the site closes.
        // Returning false raises AccessDenied: Google sign-in lands on /sign-in?error=AccessDenied,
        // and the magic link form shows its own message (see signInWithMagicLink).
        async signIn({ user, account }) {
            // Students sign in with a class code + password; teachers create those accounts.
            if (account?.type === 'credentials') return true;

            if (account?.provider === 'google') {
                const linkedAccount = await prisma.account.findUnique({
                    where: {
                        provider_providerAccountId: {
                            provider: 'google',
                            providerAccountId: account.providerAccountId,
                        },
                    },
                    select: { userId: true },
                });
                if (linkedAccount) return true;
            }

            if (!user?.email) return false;
            const existingUser = await prisma.user.findUnique({
                where: { email: user.email },
                select: { id: true },
            });
            return !!existingUser;
        },
        // user only comes back when loggin in with  GOogle
        async session({ session, token }) {
            if (session.user) {
                // getRefresh
                session.refreshToken = token.refreshToken
                session.refraccessTokenExpires = token.refraccessTokenExpires
                // Set up the google classroom credentials for query 
                session.googleProviderId = token?.googleProviderID ?? '';
                session.accessToken = token.accessToken;
                // Set the user ID from the token
                // @ts-expect-error: let there be any here
                session.user.id = token.sub;
                // this was needed for an update, can just set this to token.role as string after May 15th
                session.user.role = token?.role ? token.role as string : token?.email ? 'TEACHER' : 'STUDENT';
                session.user.name = token.name;
                session.user.username = token.username as string;
                session.user.avatarURL = token.avatarURL as string;

                // Setting the classroomId and teacherId for student sessions
                if (token?.classroomId) {
                    session.classroomId = token.classroomId as string
                }
                if (token?.teacherId) {
                    session.teacherId = token.teacherId as string
                }
            }

            return session
        },
        async jwt({ token, user, trigger, account, session }) {
            try {
                // Handle session updates from update() calls
                if (trigger === 'update' && session?.user) {
                    if (session.user.avatarURL) {
                        token.avatarURL = session.user.avatarURL
                    }
                    if (session.user.name) {
                        token.name = session.user.name
                    }
                }

                if (user) {
                    if (account) {
                        // pass the accessToken and provierAccount ID to the token to pass to the session
                        token.googleProviderID = account?.provider === 'google' ? account?.providerAccountId : '';
                        token.accessToken = account.access_token;
                        token.refreshToken = account.refresh_token; // Store refresh token
                        token.accessTokenExpires = Date.now() + account.expires_at! * 1000; // used to create a new token
                        // Store student-specific data in token
                        if (user?.classroomId) {
                            token.classroomId = user.classroomId
                        }
                        if (user?.teacherId) {
                            token.teacherId = user.teacherId
                        }
                    }

                    if (trigger === 'signIn') {
                        // If signing back in, just set the token to the user name that is already encyrpted
                        token.name = decryptText(user.name as string, user.iv as string)
                        token.username = decryptText(user.username as string, user.iv as string)
                        token.avatarURL = user.avatarURL
                        token.role = user.isAdmin ? 'ADMIN' : user.email ? 'TEACHER' : 'STUDENT'
                    }
                }
            } catch (error) {
                console.error('erroring signing in ', error)
            }
            return token
            //assign user fields to the token
        },
        async redirect({ url, baseUrl }) {
            // Ensure the user is redirected to a valid page after signing in
            return url.startsWith(baseUrl) ? url : baseUrl;
        },
    }
})

