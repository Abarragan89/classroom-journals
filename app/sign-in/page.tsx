import { Metadata } from "next"
import { auth } from "@/auth";
import { redirect } from "next/navigation"
import SignInMainForm from "./sign-in-main-form";
import Header from "@/components/shared/header"


export const metadata: Metadata = {
    title: 'Sign In'
}

export default async function SignIn({ searchParams }: { searchParams: Promise<{ error?: string }> }) {

    const session = await auth()

    if (session) {
        return redirect('/')
    }

    // AccessDenied comes from the signIn callback in auth.ts: new teacher sign-ups are closed
    const { error } = await searchParams

    return (
        <main id="main-content">
            <Header />
            <h1 className="text-center h1-bold mt-[110px] mb-2">Sign In</h1>
            <div className="flex-center w-full">
                <div className="w-full px-5 max-w-md mx-auto">
                    {error === 'AccessDenied' && (
                        <p role="alert" className="text-center text-destructive text-sm mb-4">
                            JotterBlog is closing and isn&apos;t accepting new accounts. If you already have one, sign in with the Google account or email you signed up with.
                        </p>
                    )}
                    <SignInMainForm />
                </div>
            </div>
        </main>
    )
}
