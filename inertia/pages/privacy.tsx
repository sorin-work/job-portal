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
            Your profile (with your skills, experience and education) and CV are not public.
            Companies can search for candidates, but they only find people who switched that on. It
            is off for everybody until they do, and it needs a confirmed email address.
          </li>
          <li>
            If you switch it on, companies with an open advert see your headline, your text about
            yourself, your skills, your job titles with years and descriptions, and your country if
            you chose one. They see the names of your employers only if you allow it. They do not
            see your name, email, phone, CV, city or education. We take names, addresses, phone
            numbers and links out of the text as far as we recognise them; the preview shows you the
            result. A company you applied to may recognise you by it.
          </li>
          <li>
            You are hidden from the companies in your experience unless you let them in, and from
            any company you add. We compare names, and we do not check who is behind a company
            account. A company is not told that you hide from it.
          </li>
          <li>
            A company can ask to talk about an advert. It gets your name and email, and your phone
            and CV if you tick them, only when you say yes. If you say no it sees "not interested".
            If you do not answer, switch the search off or hide from it, it sees "no answer".
          </li>
          <li>
            Switching off works at once and ends the requests you have not answered. What you shared
            with a yes stays with that company until you delete your account.
          </li>
          <li>
            A skill that only you wrote is never suggested to anyone. Companies see it on your
            applications, and in the talent pool if you are in it.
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
            Deleting your account removes your profile, CV files, saved jobs, alerts and contact
            requests, with what you shared through them, and removes your details, the copy of your
            profile, CV, cover letter and answers from every application. The company keeps only
            that an anonymous application existed and how far it went.
          </li>
        </ul>
        <h2 className="pt-2 text-lg font-semibold">Employers</h2>
        <ul className="list-disc space-y-1 pl-6">
          <li>
            What your team does in the company (adverts, moves of applicants, invitations) is
            recorded in the activity log, with the email of who did it. So is every profile opened
            in the talent pool, with a random code instead of a name.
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
