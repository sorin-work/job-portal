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
          <li>Your profile and CV are not public. Nobody can search for candidates.</li>
          <li>
            When you apply, the company gets a copy of your name, email, phone, headline, CV, cover
            letter and answers. That copy stays the same if you edit your profile later.
          </li>
          <li>
            The company's team can write notes and give ratings. You do not see those, but they are
            about you.
          </li>
          <li>
            A company can invite you to a written interview in which an AI model asks the questions.
            You are told so and have to agree before it starts, and you can ask for a person
            instead. The questions, your answers and their times are stored. The company's team
            reads them when the interview is over, and you can read them as well. No program scores
            you or decides about your application.
          </li>
          <li>
            To write the next question, the advert, the topics and your answers are sent to the AI
            model this site is set up with, which may be run by another company. Your name, contact
            details, CV and profile are not sent.
          </li>
          <li>
            You can withdraw an application at any time before a decision. The company sees that you
            withdrew.
          </li>
          <li>
            Deleting your account removes your profile, CV files, saved jobs and alerts, and removes
            your details, CV, cover letter, answers and interviews from every application. The
            company keeps only that an anonymous application existed and how far it went.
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
          requests. There are no tracking or advertising cookies. While you write an answer in an
          interview, the unsent text is kept in your browser until it is sent.
        </p>
      </article>
    </AppLayout>
  )
}
