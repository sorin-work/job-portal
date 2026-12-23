import AppLayout from '~/layouts/app_layout'
import { HOUSE_MARK } from '@domain/house'
import { KEEP_QUESTIONS_DAYS } from '@domain/advert_questions'
import { KEEP_ITEMS_DAYS } from '@domain/notification_kinds'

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
            see your name, email, phone, CV, city, education or links. We take names, addresses,
            phone numbers and links out of the text as far as we recognise them; the preview shows
            you the result. A company you applied to may recognise you by it. If you allow it, they
            also see that you have a valid general interview and in which field, and nothing more
            about it.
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
            A company can also invite you to apply. A yes to that is an application: the company
            gets the same copy of your profile as when you apply yourself, and your phone and CV if
            you tick them. If you had applied for that advert already, the company is not told so
            when it invites you; it learns that the two are the same person only if you say yes.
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
            If this site is set up for it, you can connect GitHub to get suggestions. We ask GitHub
            only for what is public: which account it is, the website on it, and the names, dates
            and languages of repositories that belong to it. We read that once, end the access and
            keep no key to your account. The suggestions wait like those from a CV. If you put the
            account on your profile, we keep its address, its number and when you signed in to it,
            and the companies you apply to see the address with "confirmed" and the month. That says
            that you could sign in to it then, not who wrote what is there. If the account is
            confirmed on another profile here, whoever connects it is told so, without a name.
          </li>
          <li>
            You can also upload the file with your data that LinkedIn gives you. We open only the
            parts with your profile (headline, summary and location), positions, education and
            skills. Messages, connections and contacts that may be in it are never opened, and the
            file is not stored. We ask LinkedIn for nothing. No AI model is used for this.
          </li>
          <li>
            When you apply, the company gets a copy of your name, email, phone, headline, skills,
            experience, education, links, CV, cover letter and answers, and the availability and
            work preferences you leave in the form. That copy stays the same if you edit your
            profile later.
          </li>
          <li>
            The company decides who in its team reads your application. Owners and recruiters read
            all of them. Others read only the applications to the adverts they were given, or only
            the ones they are asked to talk about. Whoever only talks to you sees your name,
            headline, CV, cover letter, profile, start date, hours and time zone, but no minimum
            pay, answers, scores or notes of others. Your email and phone are not on that page, but
            they can be in your CV. We store who was given which application, and delete that when
            you delete your account.
          </li>
          <li>
            The company may fetch that application, with the CV, from this site into a hiring system
            of its own, which may be run by another company. It can fetch what is in the sentence
            before, but not a minimum pay, even a shared one, and not which skill tests you passed.
            What happens here afterwards cannot be fetched: interviews, scores, recordings, videos,
            code, notes, ratings and whether you had your identity checked. The other system is only
            told, with a number and not your name, that you applied, withdrew, were moved to another
            stage or finished a written interview. How long that system keeps its copy is up to the
            company, so ask the company about it. Of applications you sent before the form said
            this, the company can fetch only the advert, the stage and the dates.
          </li>
          <li>
            The company can also have news about applications posted in a chat of its own, in Slack
            or Microsoft Teams, which are run by other companies: that you applied and that you
            finished a written interview. Such a message has your name, the title of the advert, the
            stage and a link that only the company's team can open. It has no contact details, no
            CV, nothing you wrote and no result. Everybody in that chat can read it, also people who
            have no account here. How long it stays there is up to the company. We cannot take it
            back, also not when you delete your account; ask the company to delete it. From then on
            nothing about you is posted. Nothing is posted about applications you sent before the
            form said that the company can take copies.
          </li>
          <li>
            Some adverts may be from whoever runs this site. They carry the mark "{HOUSE_MARK}" next
            to the company. The admins of this site read those applications, with the CV, answers
            and everything else that a company sees, and so do colleagues they invited to work on
            these adverts, as far as their role allows. While such an advert is open, they can also
            search the candidates who switched that on, like any other company. If the advert is for
            a client, the client has no account and sees nothing here. In the app admins cannot open
            an application to any other company.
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
            If a company turns you down, it can add a reason and a text. You get both by email and
            see them on your application while it is rejected. If the company takes the decision
            back, they are gone from your page and its team can still read them. They are not in
            what the company can download or fetch from this site, and they are deleted with your
            account. If this site has an AI model set up, somebody of the team can have it draft
            that text. The advert and the notes about you that they tick are sent to the model this
            site is set up with, or to one the company has chosen itself, and either may be run by
            another company. Your name, email address and phone number are taken out before, as far
            as the software recognises them. A person has to read the draft before it can be sent to
            you, and no model takes part in the decision.
          </li>
          <li>
            The app can compare the skills, years and passed skill tests on your application with
            what the advert asks for, and the company can sort its applicants by that. It is a fixed
            calculation that leaves out your name, age, location and gaps in your CV. It decides
            nothing, and it is not stored. On an advert you see how your own profile fits; nobody
            else sees that, and you never see how others fit.
          </li>
          <li>
            If companies can find you, the same calculation compares you with their adverts and puts
            you on a list next to the people who applied. It uses only what the preview shows, so
            your skills, full years and the skill tests you show, and your name is not on it. If you
            applied as well, you are on it twice and the company is not told, but it may recognise
            you.
          </li>
          <li>
            If this site is set up for it, you can agree to be matched by meaning, so that you and
            an advert find each other although you use different words. It is off until you say yes.
            Then your headline, your skills and the titles and descriptions of your jobs are sent to
            an AI model, which may be run by another company, and again when they change. Names,
            contact details, employers, and lines about age, nationality, gender or family are taken
            out before, as far as the software recognises them; your text about yourself, places,
            dates and education are not sent. The model answers with a row of numbers, which we
            store. It puts adverts on your list of jobs for you, and you on the lists of companies
            that can find you anyway, always marked and after everybody who fits by skills or words.
            It changes no score. The numbers are deleted when you switch it off or delete your
            account. If you only stop letting companies find you, no company finds you by them, and
            they are kept for your own list.
          </li>
          <li>
            A company can invite you to a written interview in which an AI model asks the questions.
            You are told so and have to agree before it starts, and you can ask for a person
            instead. The questions, your answers and their times are stored. The company's team
            reads them when the interview is over, and you can read them as well. No program decides
            about your application.
          </li>
          <li>
            For each of these answers we note how long the question was open, when the first text
            came, how many characters were pasted and how often the page was in the background. We
            do not note which keys you press, what you do elsewhere or where a pasted text came
            from. You see these numbers next to your answer. The company's team sees only the last
            two, and not how long you took. They go to no AI model, are no part of a score and
            nobody can sort or filter by them. Until an answer is sent, your browser keeps them next
            to the unsent text. They are deleted with the interview when you delete your account,
            and nothing is noted about interviews that started before the page said so.
          </li>
          <li>
            Before an interview, a skill test or a coding exercise you can choose more time, without
            saying why, and you can take breaks. No company, no admin page, no AI model and no score
            is told. How much time you have is kept while it runs and forgotten at the end. Only if
            you say "every time" do we store your choice, without a date or a reason, until you
            change it on your profile or delete your account. If you ask for a person instead of an
            interview, the company is told that you would rather talk to a person and nothing else
            about it. Its answer and the days of the request are deleted with the interview.
          </li>
          <li>
            After the interview an AI model may suggest a score from 1 to 5 for each topic, with a
            reason and quotes from your answers. The team can correct it, and the correction is
            stored with who made it. There is no score for the whole interview, and no score moves
            or rejects anyone. Once the company has decided, or earlier if it lets you, you can read
            in words how each topic was judged, with the quotes. You do not see the numbers and the
            reasons here; ask the company if you want to know them. Interviews that started when
            this page still said that no program scores you are not scored.
          </li>
          <li>
            For 30 days from the decision, or from the day the company lets you read it, you can ask
            once per interview that a person looks at it again. We store your reason and when you
            sent it. The team of the company reads it, no AI model gets it, and it cannot be fetched
            into another system. The company is asked to answer within 14 days and is reminded; you
            read its answer and whether anything changed, and that the person had or had not judged
            the interview before, but not who it was. The decision stays as it is unless the company
            changes it. Your request and the answer are deleted with the interview when you delete
            your account.
          </li>
          <li>
            To see how good these suggestions are, the people who run this site see how often
            companies changed them, per topic and AI model. They see counts over at least ten
            interviews at three companies, without names, answers or companies. Tests of whether the
            scores depend on a name or a second language use invented interviews, never yours.
          </li>
          <li>
            To write the next question, the advert, the topics and your answers are sent to the AI
            model this site is set up with, or to one that the company you applied to has chosen
            itself. Either may be run by another company. To suggest scores, the questions, your
            answers and what the company hopes to read are sent to such a model as well. Your CV and
            profile are not sent, and neither are your name and contact details, unless you write
            them into an answer; before scoring, your name, email address and phone number are taken
            out of your answers wherever the program recognises them.
          </li>
          <li>
            You can also take a general interview about your field, which no company asked for. The
            questions, your answers and suggested scores are stored and sent to an AI model in the
            same way, with the name of the field instead of an advert. A company reads them only on
            an application you attach the interview to, and only the latest one you finished. If you
            take it again, the earlier one is deleted with its scores, and companies are not told
            about it. A company's corrections of the scores are seen by that company alone. After
            six months it cannot be attached to new applications; where it is attached, it stays
            until you take it off, delete it or delete your account. After you delete one we keep
            the day you last started, because you can take it once a month.
          </li>
          <li>
            If this site is set up for it, you can take a practice interview: an AI model asks three
            questions about a topic you pick and says what was clear and what was missing in your
            answers. The questions, your answers and these remarks are sent to that model, which may
            be run by another company, but we do not store them. They are only in your browser, and
            gone when you leave the page. We store that you practised and when, and how often the
            model was asked, because there are only a few a month, and delete that soon after the
            month is over. Companies never learn that you practised.
          </li>
          <li>
            If you take a skill test, we store when, which questions you got, how many answers were
            right and whether you passed. What you ticked is deleted once it is counted. You see the
            result; companies do not, and neither do the pages for the admins of this site. If you
            passed, you can show that: companies then see "Test passed" next to the skill, with the
            month on applications and without it in the talent pool, for a year at most, and it adds
            a little to your match. If you did not pass or keep it to yourself, nothing says so
            anywhere and your match stays as it was. An application you sent keeps what it was sent
            with.
          </li>
          <li>
            A company can send you a coding exercise. You read what it involves and have to agree
            before it starts, and you can say that you would rather show your work in another way.
            Your code is saved while you write, and so is every run with the code as it was then,
            its time and its results. The company's team reads all of that when the exercise is
            over, but not when you ran it or how long you took; you can read your code there as
            well. If there are tests that you cannot see, you are told so. The code runs in a
            separate program on this site's side that has no network. No result decides about your
            application.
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
            If you apply after you opened somebody's referral link, the form says so before you send
            it, and you can leave the referral out. If you keep it, the company sees on your
            application who sent the link. That person sees how many people applied through it, and
            if you are hired, that a reward is waiting and later whether you were still there after
            the time the advert names. They never see your name, your application or that you were
            rejected, but if you are the only one who used the link they can tell that it is about
            you. To see that a link is not the sender's own, we compare the email addresses and
            phone numbers of the two accounts. A referral is no part of your match.
          </li>
          <li>
            A company can show its open adverts on its own website. That list comes from this site,
            without a cookie, and we do not store who looks at it or where. If you open an advert
            from there, its address says so. When you press "Apply now", your session remembers it
            for that advert, so that it is still known after you signed in or created an account,
            and the form asks if we may tell the company. If you leave that ticked, the company sees
            on your application that you came from its own site, and how many applicants did. If
            not, your application says nothing about it. It is no part of your match and goes when
            you delete your account.
          </li>
          <li>
            A company can send you an offer with pay, dates and a text. We store what it sent,
            exactly as you saw it, and your answer: when you accepted and the name you typed, or
            that you declined and the reason if you give one. The team of that company reads all of
            it, and nobody else on this site. An offer you accepted is an agreement between you and
            the company, so it stays with the company when you delete your account, with your name,
            the terms, the text and the time, for ten years at most after that. You cannot read it
            here any more then, so print it first. All other offers are deleted with your account.
            If this copy of the app uses an outside service for signing, the page of the offer names
            it, and the offer, your name and your email address go there only when you press the
            button.
          </li>
          <li>
            A company can offer you times for a talk with a person. We store the times, the one you
            picked, the time zone you chose for it and what you write to the company about it. You
            see the names of the colleagues who take part, and they see yours. If somebody else
            takes a time, it is gone from your page and nothing says why; other applicants learn as
            little about you. Both sides get emails with a file for the calendar, in which your name
            is written for the company. If you put such a file into your calendar, or a colleague
            does, the entry there is not in our hands. When a talk is cancelled, everybody it
            concerns gets a file that takes it out again, also when you delete your account.
          </li>
          <li>
            People of the company who talk to you may fill in a form about it here: what they heard
            about each topic, in words and without points, what they recommend and why. The team
            reads the forms, each of them after writing their own or choosing to write none, and can
            download them. You do not see them here, but they are about you, so ask the company if
            you want to know what they say. No program reads or adds them up, and they move or
            reject nobody. They are deleted when you delete your account; a file the company
            downloaded before is not in our hands.
          </li>
          <li>
            You can withdraw an application at any time before a decision. The company sees that you
            withdrew.
          </li>
          <li>
            A company sees how long its applications stay in each stage, as numbers over all of
            them, and which applicants have waited the longest, so that it notices when it keeps
            people waiting. These numbers are not split by anything about you.
          </li>
          <li>
            A company that knows you, from an application or because you said yes to its request,
            can offer you a place in a project. We store the offer, your answer, the days, whether
            you wait for a place and at which position. The company's team sees that next to your
            name. If you do not answer, withdraw the application the offer came from, switch the
            search off or hide from the company, the offer shows as "no answer". A place you already
            have stays until you give it up or the company ends it. A company is not told about your
            projects at other companies; if two overlap, only you see it. When the company takes you
            out it has to give a reason, which you can read. When it changes the order of a waiting
            list it notes why, which only its team reads; ask them if you want to know.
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
            If a company hires you as a contractor and starts an engagement here, it enters your
            rate, a weekly limit and the dates. You enter the time you worked per day and, if you
            like, a note. That is all there is: nothing measures your time, takes screenshots or
            watches what you do. The company's team sees a week once you submit it, and not your
            drafts or your time zone. Approved weeks are locked. If you delete your account, weeks
            that are not approved are deleted, and so are all your notes and reasons. The approved
            ones stay with the company, because its accounts are made of them: the days, hours,
            rates and sums with the title and the dates of the engagement. Your name and contact
            details are not in them, but an offer you accepted and the invoices here have your name,
            and so may the company's own papers, so it can still tell whose hours they were.
          </li>
          <li>
            An invoice for approved weeks shows your name, the details you entered for invoices, and
            the hours, rates and sums. You and the company see it. Once issued it is never changed
            and never deleted, because both of you have to keep such papers for years by law. So it
            stays, with your name on it, when you delete your account; what goes is the link to your
            account and the details you entered for further invoices. Our own ledger has sums and
            numbers of invoices and no names. While money for you is on its way, your account cannot
            be deleted, because we would no longer know where to send it.
          </li>
          <li>
            If this site can pay you and you set up payouts, we send your email address and your
            country to the payment provider, Stripe. Your bank details and whatever else it needs
            you enter there. We never see them; we keep the number of your account there and whether
            it is ready. The company sees whether you can be paid through this site, and nothing
            more about it. The provider also gets the number and the sum of each invoice. The
            account there is yours: deleting your account here removes its number from this site but
            does not close it.
          </li>
          <li>
            Deleting your account removes your profile, skill tests, work preferences, CV files,
            saved jobs, alerts, general interviews, places in projects and contact requests, with
            what you shared through them, and removes your details, the copy of your profile, CV,
            cover letter, answers, interviews with their recordings and scores, coding exercises
            with every run, answers on video, talks, and preferences from every application. On this
            site the company keeps only that an anonymous application existed, how far it went and
            when, and if it hired you through a referral link, also who sent it and whether a reward
            was due. An offer that you accepted, the hours a company approved and the invoices for
            them stay there as well, as described above. If it fetched your application into a
            system of its own, we let that system know that you are gone, but we cannot delete the
            copy there; only the company can. The same goes for messages with your name in a chat of
            the company, which is not told. If you had your identity checked, we also ask the
            provider to delete what it collected, and keep the number of that check until the
            provider confirms.
          </li>
        </ul>
        <h2 className="pt-2 text-lg font-semibold">If you ask about an advert</h2>
        <ul className="list-disc space-y-1 pl-6">
          <li>
            Anybody can ask on the page of an advert, also without an account. If an AI model
            answers there, your question goes to the one this site is set up with or that the
            company has chosen, which may be run by another company, together with the text of the
            advert and of the company&apos;s page. If you are signed in, we take out your name and
            phone number, and email addresses always, as far as we recognise them. We store the
            answer with a code made from the question, so that the next person with the same
            question gets it at once, and neither the question nor who asked. To keep one visitor
            from using it all up, we count questions per network address for a day and delete the
            count soon after.
          </li>
          <li>
            A question to the team needs an account, because the answer comes by email. The team
            reads the question without your name and contact details, as far as we recognise them,
            with the day it was asked. It is not told who you are, also not when you apply. If you
            write something that only you can know, they may still guess. They can put the question
            on the advert in their own words, without you, and that stays when you go.
          </li>
          <li>
            Your questions and the answers to them are deleted {KEEP_QUESTIONS_DAYS} days after the
            answer, or when you delete them or your account. Whoever runs this site can see in the
            database whose question it was.
          </li>
        </ul>
        <h2 className="pt-2 text-lg font-semibold">If you refer somebody</h2>
        <ul className="list-disc space-y-1 pl-6">
          <li>
            Your personal link to an advert has a random code and not your name. Who opens it is not
            told whose it is. We send your link to nobody and store nothing about people who only
            open it, so we cannot tell you about them either.
          </li>
          <li>
            If somebody applies through it, the company sees your name on that application, and your
            email address as well if it hires them, so that it can pay you.
          </li>
          <li>
            If you delete your account, your links stop working, your name goes from the
            applications and rewards that are not paid yet end. The company keeps that there was a
            reward and whether it was paid, without your name.
          </li>
        </ul>
        <h2 className="pt-2 text-lg font-semibold">Employers</h2>
        <ul className="list-disc space-y-1 pl-6">
          <li>
            What your team does in the company (adverts, moves of applicants, invitations, offers of
            places in projects, rates, approvals and invoices of contractors) is recorded in the
            activity log, with the email of who did it. So is every profile opened in the talent
            pool, with a random code instead of a name.
          </li>
          <li>
            If a candidate asks that a person looks at their interview again, your answer is stored
            with who wrote it. Your team sees your name next to it. The candidate does not, but
            reads whether that person had corrected a score or made the decision before.
          </li>
          <li>
            For each member we store the role, and which adverts or applicants were given to them. A
            change of either is in the activity log with their email. What was given is deleted when
            they leave or get another role. Colleagues with an advert in common read its part of the
            log; interviewers read none of it.
          </li>
          <li>
            An offer you send carries your name, and the candidate can read it. It keeps your name
            when you delete your account, because it is part of what was sent.
          </li>
          <li>
            A form you fill in after a talk with an applicant is saved while you write, and your
            browser keeps what the server does not have yet. Until you send it nobody else in your
            company can see it. Your colleagues can read it with your name once it is sent, and the
            applicant can ask your company for it. If you leave the company, a draft is deleted, and
            what you sent stays with your name, or without it if you delete your account. The
            activity log says that you sent a form and not what it says. If you choose to read the
            forms without writing one, your team can see that.
          </li>
          <li>
            CV links work for ten minutes and only for those of the company who may open the
            application at that moment; for our own adverts that includes the admins of this site. A
            program of the company that has a token gets links that work for five minutes for
            whoever has them.
          </li>
          <li>
            If your owners make tokens for our API, we store the name of each, who made it, when it
            was last used and a fingerprint of it, but not the token. If they add a webhook, we
            store its address, its secret encrypted, and for thirty days what we sent there and
            whether it arrived; a message has numbers in it and no names. A message that somebody
            deleted their account is kept until it has arrived or the webhook is deleted. Making and
            revoking tokens and changing webhooks is recorded in the activity log.
          </li>
          <li>
            If your owners connect a channel in Slack or Microsoft Teams, we store its address
            encrypted, because whoever has it can write there. Owners see only the server and the
            last four characters. For thirty days we keep which application each message was about,
            by number, and whether it arrived. Connecting, changing, testing and disconnecting is
            recorded in the activity log, without the address.
          </li>
          <li>
            If this site has an AI model set up and you ask it to draft or check an advert, your
            notes and the company name, or the advert's text, go to whoever runs that model. That
            happens only when you press the button. The app does not store the notes or the answer.
          </li>
          <li>
            If you ask it for a draft of what to tell somebody you turn down, the advert and the
            notes you tick go there in the same way, without the names of your colleagues as far as
            the software recognises them. The draft is not stored; what you send is.
          </li>
          <li>
            If this site has an AI model set up, it answers questions of visitors on your adverts.
            For that the text of the advert, of your company&apos;s page and of the answers you put
            on the advert goes to that model. You can switch it off for each advert. When you answer
            a question, whoever asked gets the answer from your company and not your name; your
            colleagues and the activity log see that it was you.
          </li>
          <li>
            If this site matches by meaning, the text of your open adverts goes to the AI model that
            it uses for this, and so do the words you search the talent pool with, except words in
            quotes. Email addresses, phone numbers and links are taken out as far as the software
            recognises them. We store numbers that stand for an advert until it is closed. The words
            of a search are not stored in the database; the numbers for the last ones stay in the
            memory of the server for a while.
          </li>
          <li>
            For every call to an AI model the app counts what it was for, your company, the model,
            the tokens, the time, the result and the cost, for thirteen months. It keeps neither the
            text nor whom it was about. Your owners see the sums for your company, and the people
            who run this site see them for all.
          </li>
          <li>
            If your company connects a model of its own, its key is stored encrypted and shown to
            nobody. It is deleted when you remove it or when the last person leaves the company.
            What candidates write in interviews then goes to the provider you chose, except for
            those who agreed to an interview before this page said so.
          </li>
          <li>
            If you pay an invoice through this site, you do that on the pages of the payment
            provider, Stripe. It learns the number and the sum of the invoice from us, and your card
            or bank details from you. We keep the number of the payment, the sum, and whether it was
            refunded or disputed. Messages from the provider are kept for 90 days, as numbers only.
            What you enter for your invoices is printed on them and stays there.
          </li>
          <li>
            If this site has plans and your company pays for one, an owner does that on the pages of
            the payment provider, Stripe. It learns the name of the company from us, and an email
            address for the bills and the card or bank details from you. We keep which plan it is,
            until when it is paid, whether a payment is missing, and the numbers Stripe has for it.
            When the last person leaves the company, the plan ends and we have the customer deleted
            there; bills that were issued stay with Stripe. Where searches in the talent pool have a
            limit, we count different ones by a code that does not say what was searched for, and
            delete that after about two months.
          </li>
        </ul>
        <h2 className="pt-2 text-lg font-semibold">Emails and other work in the background</h2>
        <p>
          Emails, reading a CV, scoring an interview and messages to webhooks wait in a list until
          the app gets to them, usually a second. The list says what to do and for which record, by
          number, and not your name, address or texts. Links that open an account, and the code with
          which GitHub lets us read once, are kept in it encrypted. What an entry says is deleted
          when it is done, and after two weeks if it keeps failing; that it was done is kept for a
          day. Entries for your account are deleted with it.
        </p>
        <h2 className="pt-2 text-lg font-semibold">Notifications</h2>
        <p>
          For the bell at the top we store what kind of news you got, for which record, by number,
          where it leads, when it came and when you read it. We do not store the text or anybody's
          name: the line you see is written when you look, so it disappears with what it was about.
          Nobody else sees what you have read. All of it is deleted after {KEEP_ITEMS_DAYS} days,
          and at once with your account. If you choose which emails you get, we keep that choice,
          the time zone of your browser at that moment, so that the daily summary comes in the
          morning, and when the last one was sent. The links in emails that turn one kind off work
          without signing in, for whoever has the email.
        </p>
        <h2 className="pt-2 text-lg font-semibold">Cookies</h2>
        <p>
          One session cookie keeps you signed in and one cookie protects forms against cross-site
          requests. If you open a referral link, a third one remembers which link and when, for 30
          days at most, so that whoever sent it gets credit if you apply. It says nothing about you,
          is read by this site only, and goes when you send the form or press "Forget the link" on
          the advert. There are no advertising cookies and none that follow you around. While you
          write an answer in an interview or tick answers in a skill test, what is not sent yet is
          kept in your browser until it is sent. The same goes for the code of a coding exercise,
          until the exercise is over and you have seen its page. A question that you type on an
          advert is kept there until you send it to the team or close the tab.
        </p>
      </article>
    </AppLayout>
  )
}
