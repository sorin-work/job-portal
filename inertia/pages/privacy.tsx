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
            If this site is set up with an AI model, you can have it read your CV. Only when you ask
            for that, the text of the CV is sent to the model the site is configured with, which may
            belong to another company. The file itself is not sent, and lines about age,
            nationality, gender or family are taken out as far as the software recognises them. What
            the model suggests is kept until you have chosen, for seven days at most, and nobody
            else sees it.
          </li>
          <li>
            When you apply, the company gets a copy of your name, email, phone, headline, skills,
            experience, education, CV, cover letter and answers, and the availability and work
            preferences you leave in the form. That copy stays the same if you edit your profile
            later.
          </li>
          <li>
            Your minimum pay is private unless you choose to share it. While it is private it is not
            part of the application, and no company can see it, filter by it or tell that you
            entered one.
          </li>
          <li>
            The company's team can write notes and give ratings. You do not see those, but they are
            about you.
          </li>
          <li>
            The app can compare the skills and years on your application with what the advert asks
            for, and the company can sort its applicants by that. It is a fixed calculation that
            leaves out your name, age, location and gaps in your CV. It decides nothing, and it is
            not stored. On an advert you see how your own profile fits; nobody else sees that, and
            you never see how others fit.
          </li>
          <li>
            A company can invite you to a written interview in which an AI model asks the questions.
            You are told so and have to agree before it starts, and you can ask for a person
            instead. The questions, your answers and their times are stored. The company's team
            reads them when the interview is over, and you can read them as well. No program decides
            about your application.
          </li>
          <li>
            After the interview an AI model may suggest a score from 1 to 5 for each topic, with a
            reason and quotes from your answers. The team can correct it, and the correction is
            stored with who made it. There is no score for the whole interview, and no score moves
            or rejects anyone. You do not see the scores here; ask the company if you want to know
            them and how they came about. Interviews that started when this page still said that no
            program scores you are not scored.
          </li>
          <li>
            To write the next question, the advert, the topics and your answers are sent to the AI
            model this site is set up with, which may be run by another company. To suggest scores,
            the questions, your answers and what the company hopes to read are sent to such a model
            as well. Your CV and profile are not sent, and neither are your name and contact
            details, unless you write them into an answer; before scoring, your name, email address
            and phone number are taken out of your answers wherever the program recognises them.
          </li>
          <li>
            If this site is set up for it, you can speak an answer in an interview instead of typing
            it. The recording is sent to an AI model that writes it down, which may be run by
            another company, and you correct the text before you send it. We delete the recording as
            soon as it is written down, or after about a day if that does not work, and the
            uncorrected text when you send your answer. Only if you tick that a recording may be
            kept, the company's team can listen to it once the interview is over. You can delete it
            on the page of the interview at any time. Nobody analyses your voice. If you have a
            question read aloud, its text is sent to such a model, or read by a voice that is on
            your own device.
          </li>
          <li>
            A company can ask you two or three questions after you applied, which you answer on
            video or in writing. Both count the same, and you need no camera. We store a video once
            you decide to use it, and only you can watch it until you send your answers. Then the
            team of that company can watch it, and nobody else on this site. No program analyses it:
            not your face, voice, feelings, looks or surroundings, and nothing writes it down or
            scores it. It is deleted 90 days after you sent it, or earlier if you delete it
            yourself, which you can do at any time, also after withdrawing the application. What you
            do not send is deleted when the time for the questions runs out, after 14 days. Written
            answers stay with the application like its other parts.
          </li>
          <li>
            You can withdraw an application at any time before a decision. The company sees that you
            withdrew.
          </li>
          <li>
            If this copy of the app offers identity checks, they are optional. An outside provider,
            named on your profile before you start, takes the photos of your document and your face
            and keeps them. We store that you were checked, when, how it ended and whether the name
            on the document is the same as on your profile: no photo, document number, date of birth
            or name from the document. Companies you applied to see that you are verified, the month
            and whether the names are the same; they are never told about a check that failed.
          </li>
          <li>
            Deleting your account removes your profile, work preferences, CV files, saved jobs,
            alerts and contact requests, with what you shared through them, and removes your
            details, the copy of your profile, CV, cover letter, answers, interviews with their
            recordings and scores, answers on video, and preferences from every application. The
            company keeps only that an anonymous application existed and how far it went. If you had
            your identity checked, we also ask the provider to delete what it collected, and keep
            the number of that check until the provider confirms.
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
          <li>
            If this site has an AI model set up and you ask it to draft or check an advert, your
            notes and the company name, or the advert's text, go to whoever runs that model. That
            happens only when you press the button. The app does not store the notes or the answer.
          </li>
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
