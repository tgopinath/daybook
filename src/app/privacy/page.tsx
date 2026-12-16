import Link from "next/link";

export const metadata = { title: "Privacy policy" };

const UPDATED = "15 December 2026";

export default function PrivacyPage() {
  return (
    <main className="min-h-dvh bg-surface px-5 py-12 sm:px-8">
      <article className="mx-auto max-w-[680px] text-[15px] leading-relaxed text-fg-2">
        <Link href="/login" className="mb-10 inline-flex items-center gap-2.5 text-fg no-underline">
          <img src="/icon.svg" alt="" className="h-8 w-8" />
          <span className="text-[17px] font-semibold tracking-tight">My Diary</span>
        </Link>
        <h1 className="text-[28px] font-semibold tracking-tight text-fg">Privacy policy</h1>
        <p className="mt-1 text-[13px] text-fg-3">Last updated {UPDATED}</p>

        <Section title="What My Diary is">
          My Diary is a personal organiser for tasks, goals, reminders, calendar events, habits, notes and personal information. It&apos;s a personal
          project, not a commercial service. There are no ads and your data is never sold or shared for marketing.
        </Section>

        <Section title="What we store">
          <ul className="list-disc space-y-1.5 pl-5">
            <li>Your account: name, email address, an optional profile photo, and a securely hashed password if you set one.</li>
            <li>Everything you add: tasks, goals, reminders, events, habits, notes, settings and AI assistant conversations.</li>
            <li>Sign-in sessions (a random token, stored only as a hash) and, if you allow notifications, your browser&apos;s push subscription.</li>
          </ul>
        </Section>

        <Section title="Signing in with Google">
          If you choose Continue with Google, Google shares your name, email address, profile photo and a Google account ID with My Diary. They&apos;re
          used only to create and sign in to your account. My Diary doesn&apos;t get your Google password and doesn&apos;t access any other Google data,
          such as Gmail, Drive or Contacts.
        </Section>

        <Section title="How it's protected">
          Data is sent over HTTPS. Fields in Personal Information are encrypted at rest with AES-256-GCM. Only you can see your data, and every request is
          checked against your signed-in account, unless you share a link yourself.
        </Section>

        <Section title="Links you share">
          A calendar subscribe link shows your events to any app or person that has it. A shared list link shows a read-only copy of that list&apos;s task titles,
          due dates, priority and subtasks. Both use long random links that aren&apos;t listed anywhere. You can turn them off at any time, and they stop working
          straight away.
        </Section>

        <Section title="Shared lists and teams">
          When you share a list or join one, the people in it see its tasks, due dates, who they&apos;re assigned to and who completed them, and your name and
          profile photo. Nothing else in your diary is shared. The list owner can remove people at any time, and you can leave.
        </Section>

        <Section title="Calendar sync">
          If you connect Google Calendar or Outlook, My Diary reads and writes events in your main calendar to keep both in step (and nothing else in that
          account). The access tokens are stored encrypted. Disconnect in Calendar → Sync, or revoke access in your Google or Microsoft account.
        </Section>

        <Section title="Location and voice">
          Place reminders use your location only while My Diary is open (or when you come back to it), on your device. Your location isn&apos;t sent to My Diary&apos;s servers, and place
          reminders are saved on that device only. Voice capture uses your browser&apos;s speech service to turn speech into text (in Chrome that&apos;s Google);
          My Diary only receives the text.
        </Section>

        <Section title="Services that process data">
          <ul className="list-disc space-y-1.5 pl-5">
            <li>Vercel hosts the app, and Neon hosts the database (both in the United States).</li>
            <li>Google handles Google sign-in when you use it, and Google or Microsoft hold the calendar you connect for two-way sync.</li>
            <li>Your browser&apos;s speech service turns speech into text if you use voice capture.</li>
            <li>Your browser&apos;s push service (for example Google, Mozilla or Apple) delivers reminder notifications if you turn them on.</li>
            <li>If the AI assistant is enabled, the messages you send it and a summary of your tasks and schedule go to the configured AI provider to answer you.</li>
          </ul>
        </Section>

        <Section title="Your choices">
          In Settings → Data you can export everything as a file, remove sample data, or delete your account. Deleting your account permanently removes all of
          your data. Demo sessions use a temporary sample account that&apos;s deleted when you exit, or after a few hours.
        </Section>

        <Section title="Contact">
          Questions about your data: <a className="text-primary underline underline-offset-2" href="mailto:tgopinath1992@gmail.com">tgopinath1992@gmail.com</a>.
        </Section>
      </article>
    </main>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-8">
      <h2 className="mb-2 text-[17px] font-semibold text-fg">{title}</h2>
      <div>{children}</div>
    </section>
  );
}
