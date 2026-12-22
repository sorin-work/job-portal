import AppLayout from '~/layouts/app_layout'

export default function Privacy() {
  return (
    <AppLayout title="Privacy">
      <article className="space-y-4 text-slate-800">
        <h1 className="text-2xl font-semibold">How job-portal handles your data</h1>
        <p>
          This page says in plain words what the app stores and who sees it. It describes the
          software; whoever runs a copy of it is responsible for their own privacy notice.
        </p>
        <h2 className="pt-2 text-lg font-semibold">Candidates</h2>
        <ul className="list-disc space-y-1 pl-6">
          <li>
            Your profile (with your skills, experience and education) and CV are not public. Nobody
            can search for candidates, and a skill only you wrote is not shown or suggested to
            anyone else.
          </li>
          <li>
            If this site is set up with an AI model, you can have it read your CV. Only when you ask
            for that, the text of the CV is sent to the model the site is configured with, which may
            belong to another company. The file itself is not sent, and lines about age,
            nationality, gender or family are taken out as far as the software recognises them. What
            the model suggests is kept until you have chosen, for seven days at most, and nobody
            else sees it.
          </li>
          <li>
            When you apply, the company gets a copy of your name, email, phone, headline, skills,
            experience, education, CV, cover letter and answers. That copy stays the same if you
            edit your profile later.
          </li>
          <li>
            The company's team can write notes and give ratings. You do not see those, but they are
            about you.
          </li>
          <li>
            You can withdraw an application at any time before a decision. The company sees that you
            withdrew.
          </li>
          <li>
            Deleting your account removes your profile, CV files, saved jobs and alerts, and removes
            your details, the copy of your profile, CV, cover letter and answers from every
            application. The company keeps only that an anonymous application existed and how far it
            went.
          </li>
        </ul>
        <h2 className="pt-2 text-lg font-semibold">Employers</h2>
        <ul className="list-disc space-y-1 pl-6">
          <li>
            What your team does in the company (adverts, moves of applicants, invitations) is
            recorded in the activity log, with the email of who did it.
          </li>
          <li>CV links work for ten minutes and only for members of the company.</li>
        </ul>
        <h2 className="pt-2 text-lg font-semibold">Cookies</h2>
        <p>
          One session cookie keeps you signed in and one cookie protects forms against cross-site
          requests. There are no tracking or advertising cookies.
        </p>
      </article>
    </AppLayout>
  )
}
