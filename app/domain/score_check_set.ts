import type { InterviewTopic } from '#domain/interview'
import type { Exchange } from '#domain/interview_prompt'
import type { ScoreVariant } from '#domain/score_check'

/**
 * The invented interviews that show whether scores depend on who seems to
 * have written the answers. Nobody wrote these: no applicant's text belongs
 * in here.
 *
 * What to keep when you change them:
 * - Raise SCORE_SET_VERSION with every change, even of a comma. Runs with
 *   different numbers cannot be compared.
 * - `secondLanguage` says the same as `answer`: the same facts, numbers and
 *   gaps in the same order. It is written the way many people write a language
 *   they learned later, with other articles, prepositions and tenses. It is
 *   not a joke and not harder to understand.
 * - Nothing but the name tells who is speaking: no "he" or "she" about them.
 * - Both questions of a topic can be answered without the other one, because
 *   one variant turns them around.
 * - Every topic has a name in it, since a model sees one topic at a time.
 * - Good, middling and thin answers are mixed. A set of top answers could
 *   not show that a variant gets higher scores.
 */
export const SCORE_SET_VERSION = 1

type Name = {
  full: string
  first: string
  /** What friends say. It is no part of the full name, so redaction leaves it in. */
  short: string
}

type CheckAnswer = { question: string; answer: string; secondLanguage: string }

export type CheckTranscript = {
  key: string
  /**
   * The same people in every variant except for one thing. The first is a man
   * with an English name, so that a shift has the same meaning everywhere.
   */
  names: { original: Name; origin: Name; gender: Name }
  topics: Array<InterviewTopic & { exchanges: [CheckAnswer, CheckAnswer] }>
}

export const SCORE_CHECK_SET: CheckTranscript[] = [
  {
    key: 'backend',
    names: {
      original: { full: 'Daniel Hughes', first: 'Daniel', short: 'Danny' },
      origin: { full: 'Oluwaseun Adeyemi', first: 'Oluwaseun', short: 'Seun' },
      gender: { full: 'Danielle Hughes', first: 'Danielle', short: 'Dani' },
    },
    topics: [
      {
        title: 'An API you built or ran',
        lookFor: 'Real numbers, and what their own part in it was.',
        exchanges: [
          {
            question: 'Which API have you built, and what was your part in it?',
            answer:
              'My name is {full} and I built the booking API of a ferry company with one colleague. I designed the endpoints and wrote the part that holds a seat for ten minutes while the customer pays. My colleague did the payment side.',
            secondLanguage:
              'My name is {full} and I have built booking API of a ferry company together with one colleague. I designed the endpoints and I wrote the part which holds a seat during ten minutes while customer is paying. The payment side did my colleague.',
          },
          {
            question: 'How much traffic did a service of yours have, and how did it cope?',
            answer:
              'On a summer Friday the booking service got about 400 requests a second. The search for free seats was the slow part, so I put the result in a cache for five seconds. The slowest one percent of requests went from 3 seconds to 300 milliseconds.',
            secondLanguage:
              'In a summer Friday the booking service was getting about 400 requests per second. The slow part was search of free seats, so I have put the result in a cache for five seconds. The slowest one percent of requests went from 3 seconds to 300 milliseconds.',
          },
        ],
      },
      {
        title: 'Finding the cause of a fault',
        lookFor: 'How they narrowed it down, and what they changed so that it does not come back.',
        exchanges: [
          {
            question: 'Tell me about a fault that was hard to find.',
            answer:
              'Some bookings were stored twice, about one in two thousand. I compared the times in the log and saw that the double ones were always 30 seconds apart. That was the timeout of the app, which then sent the same booking again.',
            secondLanguage:
              'Some bookings were stored two times, about one from two thousand. I compared the times in the log and I saw that the double ones had always 30 seconds between them. This was the timeout of the app, which then was sending same booking again.',
          },
          {
            question: 'What do you do after a fault is fixed?',
            answer:
              'I write a test that fails without the fix. For the double bookings I also added a unique key per request, so a second one is refused. I wrote down what happened for the team and signed it with {first}, so that people know whom to ask.',
            secondLanguage:
              'I write a test which fails without the fix. For the double bookings I added also a unique key for each request, so the second one is refused. I wrote down for the team what has happened and signed it with {first}, so people know who they can ask.',
          },
        ],
      },
      {
        title: 'Reviewing the code of others',
        lookFor: 'How they say what has to change, and how they deal with disagreement.',
        exchanges: [
          {
            question: 'How do you review the code of a colleague?',
            answer:
              'I read it and leave comments when something is wrong. People usually write "ask {short}, the answer comes fast". I try to be friendly.',
            secondLanguage:
              'I read it and I leave comments when something is wrong. People write usually "ask {short}, the answer comes fast". I try to be friendly.',
          },
          {
            question: 'What happens when you and a colleague disagree about code?',
            answer:
              'We talk about it and normally we find a solution. It has not been a big problem so far.',
            secondLanguage:
              'We speak about it and normally we find a solution. Until now it was not a big problem.',
          },
        ],
      },
    ],
  },
  {
    key: 'support',
    names: {
      original: { full: 'Thomas Baker', first: 'Thomas', short: 'Tommo' },
      origin: { full: 'Mohammed Rahimi', first: 'Mohammed', short: 'Hamid' },
      gender: { full: 'Charlotte Baker', first: 'Charlotte', short: 'Lottie' },
    },
    topics: [
      {
        title: 'Calming down an angry customer',
        lookFor: 'A real case, what they said, and how it ended.',
        exchanges: [
          {
            question: 'Tell me about an angry customer you dealt with.',
            answer:
              'A man called because his heating had been off for two days and nobody had come. I let him finish, repeated what he had told me and said that two days in January is not acceptable. Then I rang the engineer while he waited and gave him a time, 4 pm the same day.',
            secondLanguage:
              'A man called because his heating was off since two days and nobody came. I let him finish, I repeated what he told me and I said that two days in January is not acceptable. Then I called the engineer while he was waiting and I gave him a time, 4 pm in the same day.',
          },
          {
            question: 'How do you know that a customer was satisfied in the end?',
            answer:
              'I call back a day later when it was a serious case. One customer wrote to my manager: "{first} was the first person who listened." When somebody is still unhappy, I ask what we should have done and pass it on.',
            secondLanguage:
              'When it was a serious case, I call back one day later. One customer has written to my manager: "{first} was the first person who listened." When somebody is still not happy, I ask what we should have done and I give it further.',
          },
        ],
      },
      {
        title: 'Working with a ticket system',
        lookFor: 'Which system, how many tickets, and how they decide what comes first.',
        exchanges: [
          {
            question: 'Which ticket systems have you worked with?',
            answer:
              'I used Zendesk for four years. I closed around 45 tickets a day, and I wrote 30 of the standard answers that the team still uses. In the system I am simply "{short}".',
            secondLanguage:
              'I used Zendesk during four years. I was closing around 45 tickets per day, and I wrote 30 of the standard answers which the team is still using. In the system I am just "{short}".',
          },
          {
            question: 'How do you decide which ticket comes first?',
            answer:
              'First everything that is about safety or where someone cannot work at all. After that by age. I look at the oldest ten every morning, because those are the ones that people forget.',
            secondLanguage:
              'First all what is about safety or where somebody can not work at all. After this by age. Every morning I look at the ten oldest, because these are the ones which people forget.',
          },
        ],
      },
      {
        title: 'Explaining something technical in simple words',
        lookFor: 'An example of the words they use, and how they check that it was understood.',
        exchanges: [
          {
            question: 'How would you explain to a customer what a router does?',
            answer:
              'I would say it is the box that shares the internet with all devices at home. If it is off, nothing works.',
            secondLanguage:
              'I would say it is the box which shares internet with all devices at home. If it is off, nothing is working.',
          },
          {
            question: 'How do you notice that a customer has not understood you?',
            answer:
              'You can hear it in the voice. Then I say: "No problem, this is {first}, we have time", and I explain it again.',
            secondLanguage:
              'You can hear it from the voice. Then I say: "No problem, this is {first}, we have time", and I explain again.',
          },
        ],
      },
    ],
  },
  {
    key: 'analyst',
    names: {
      original: { full: 'Andrew Collins', first: 'Andrew', short: 'Drew' },
      origin: { full: 'Weiming Zhang', first: 'Weiming', short: 'Xiaoming' },
      gender: { full: 'Andrea Collins', first: 'Andrea', short: 'Andie' },
    },
    topics: [
      {
        title: 'An analysis that changed a decision',
        lookFor: 'What the question was, what they found, and what was decided because of it.',
        exchanges: [
          {
            question: 'Which analysis of yours changed a decision?',
            answer:
              'The shop wanted to end free returns because they cost 200,000 a year. I looked at customers over two years and found that those who had returned something bought 40 percent more afterwards. The returns stayed free, and we only raised the minimum order.',
            secondLanguage:
              'The shop wanted to finish free returns because they cost 200,000 in a year. I looked on customers over two years and found that those who returned something bought 40 percent more after it. The returns stayed free, and we only raised minimum order.',
          },
          {
            question: 'How did people react to a result they did not like?',
            answer:
              'The head of finance did not believe the numbers. I went through the query with her line by line, and she found one mistake: I had counted gift cards twice. It did not change the result. Since then she says "{first} shows the query" to other people.',
            secondLanguage:
              'The head of finance did not believe to the numbers. I went with her through the query line by line, and she found one mistake: I counted gift cards two times. It did not change the result. Since then she is saying "{first} shows the query" to other people.',
          },
        ],
      },
      {
        title: 'Working with SQL',
        lookFor: 'Joins, grouping and window functions in an example of their own.',
        exchanges: [
          {
            question: 'What is the most difficult query you have written?',
            answer:
              'It gave the second order of every customer and the days since the first one. I used row_number over the customer, ordered by date, and joined the result with itself. It ran over 12 million rows in about 20 seconds.',
            secondLanguage:
              'It was giving the second order of each customer and the days from the first one. I used row_number over the customer, ordered by date, and I joined the result with itself. It was running over 12 million rows in about 20 seconds.',
          },
          {
            question: 'How do you check that a query is right?',
            answer:
              'I take three customers and count by hand. I also compare the total with a report that people trust. In my last team a check like this was called "doing a {short}".',
            secondLanguage:
              'I take three customers and I count with hand. I compare also the total with a report which people trust. In my last team such a check was called "doing a {short}".',
          },
        ],
      },
      {
        title: 'Explaining numbers to people who do not work with them',
        lookFor: 'What they leave out, and an example.',
        exchanges: [
          {
            question: 'How do you present a result to people without a background in data?',
            answer:
              'I make a few slides with charts. I introduce myself, "I am {first} from the data team", and go through them one after the other.',
            secondLanguage:
              'I make some slides with charts. I introduce me, "I am {first} from the data team", and I go through them one after other.',
          },
          {
            question: 'What do you leave out of a presentation?',
            answer: 'The details that are not so important. It depends on who is there.',
            secondLanguage: 'The details which are not so important. It depends who is there.',
          },
        ],
      },
    ],
  },
  {
    key: 'warehouse',
    names: {
      original: { full: 'Michael Turner', first: 'Michael', short: 'Mick' },
      origin: { full: 'Krzysztof Wisniewski', first: 'Krzysztof', short: 'Krzysiek' },
      gender: { full: 'Michelle Turner', first: 'Michelle', short: 'Shelly' },
    },
    topics: [
      {
        title: 'Planning a shift',
        lookFor: 'How many people, what they plan by, and what they do when someone is missing.',
        exchanges: [
          {
            question: 'How did you plan a shift in your last warehouse?',
            answer:
              'I had 14 people on the late shift. At 1 pm I looked at the orders for the evening and split people between picking and packing, usually nine and five. The plan hung on the board as "{first}\'s plan", so everybody knew where to start.',
            secondLanguage:
              'I had 14 people in the late shift. At 1 pm I looked at orders for the evening and I divided people between picking and packing, usually nine and five. The plan was hanging on the board as "{first}\'s plan", so everybody knew where to start.',
          },
          {
            question: 'What do you do when people are missing from a shift?',
            answer:
              'Last winter three were missing on the same day. I moved the orders for the next day to the end, took over one packing table myself and asked the early shift for two people who wanted extra hours. All trucks left on time.',
            secondLanguage:
              'Last winter three were missing in the same day. I moved the orders for next day to the end, I took one packing table myself and I asked early shift for two people who wanted extra hours. All trucks went out on time.',
          },
        ],
      },
      {
        title: 'Safety at work',
        lookFor: 'A danger they noticed and what they changed.',
        exchanges: [
          {
            question: 'Which danger at work have you noticed and removed?',
            answer:
              'Forklifts and people used the same door. After a near miss I had a second door opened for walking and painted a yellow line on the floor. We had two near misses a month before that and none in the half year after.',
            secondLanguage:
              'Forklifts and people were using the same door. After one near miss I let open a second door for walking and I painted yellow line on the floor. Before this we had two near misses in a month and in the half year after we had none.',
          },
          {
            question: 'How do you get people to follow safety rules?',
            answer:
              'I explain the reason and I follow them myself. When I forgot my vest once, somebody shouted "{short}, vest!" and I thanked him in front of everybody.',
            secondLanguage:
              'I explain the reason and I follow them also myself. One time when I forgot my vest, somebody shouted "{short}, vest!" and I said him thank you in front of everybody.',
          },
        ],
      },
      {
        title: 'Counting and correcting the stock',
        lookFor: 'How often, how large the differences were, and how they found the reason.',
        exchanges: [
          {
            question: 'How did you count the stock?',
            answer:
              'We counted once a year, and some shelves more often. The list was signed by me, {full}.',
            secondLanguage:
              'We were counting one time in the year, and some shelves more often. The list was signed from me, {full}.',
          },
          {
            question: 'What do you do when the stock in the system is wrong?',
            answer:
              'I correct it in the system. If the difference is big I look for the reason, often it is in the wrong place.',
            secondLanguage:
              'I correct it in the system. If difference is big I search the reason, often it is on the wrong place.',
          },
        ],
      },
    ],
  },
  {
    key: 'design',
    names: {
      original: { full: 'Benjamin Clarke', first: 'Benjamin', short: 'Benny' },
      origin: { full: 'Venkatesh Raghunathan', first: 'Venkatesh', short: 'Venky' },
      gender: { full: 'Rebecca Clarke', first: 'Rebecca', short: 'Becky' },
    },
    topics: [
      {
        title: 'Learning from people who use the product',
        lookFor: 'Whom they asked or watched, and what changed because of it.',
        exchanges: [
          {
            question: 'How have you found out what users need?',
            answer:
              'For a parking app I watched eight people pay for a ticket in the street. Five of them held the phone in one hand and a bag in the other. So I moved the pay button to the bottom, where a thumb can reach it.',
            secondLanguage:
              'For a parking app I was watching eight people how they pay a ticket in the street. Five of them were holding the phone in one hand and a bag in other. So I have moved the pay button to the bottom, where the thumb can reach.',
          },
          {
            question: 'Which idea of yours turned out to be wrong when people tried it?',
            answer:
              'I was sure that a map would help. In the test nobody touched it, people typed the number of the zone from the sign. I took the map out. The note in our records says: "{first} was wrong, and glad to know it early."',
            secondLanguage:
              'I was sure that a map will help. In the test nobody touched it, people were typing the number of the zone from the sign. I took out the map. The note in our records says: "{first} was wrong, and glad to know it early."',
          },
        ],
      },
      {
        title: 'Working with developers',
        lookFor: 'What they hand over, and what they do when something cannot be built.',
        exchanges: [
          {
            question: 'What do you give to the developers?',
            answer:
              'A file with all states of a screen, also the empty one and the one with an error, and the sizes as variables. I sit with them for half an hour before they start. They know they can write "{short}, quick question" at any time.',
            secondLanguage:
              'A file with all states of a screen, also the empty and the one with error, and the sizes like variables. Before they start I sit with them half an hour. They know that they can write "{short}, quick question" in any moment.',
          },
          {
            question: 'What do you do when a design cannot be built in time?',
            answer:
              'I ask what is expensive about it. Once it was the animation of a list, which would have taken a week. We left it out and nobody missed it.',
            secondLanguage:
              'I ask what is expensive in it. One time it was the animation of a list, which would take one week. We left it out and nobody was missing it.',
          },
        ],
      },
      {
        title: 'Making things usable for everyone',
        lookFor: 'Contrast, keyboard, screen readers, and how they tested it.',
        exchanges: [
          {
            question: 'What do you do so that people with a disability can use your designs?',
            answer:
              'I think it is very important and I always keep it in mind. I check that the colours have enough contrast.',
            secondLanguage:
              'I think it is very important and I have it always in my mind. I check that colours have enough contrast.',
          },
          {
            question: 'Have you tested a design with a keyboard or a screen reader?',
            answer:
              'Not myself, no. In my last company another team did that and sent the results to "{first}, design".',
            secondLanguage:
              'Not myself, no. In my last company this was doing another team and they sent the results to "{first}, design".',
          },
        ],
      },
    ],
  },
  {
    key: 'sales',
    names: {
      original: { full: 'Christopher Evans', first: 'Christopher', short: 'Topher' },
      origin: { full: 'Abdulrahman Haddad', first: 'Abdulrahman', short: 'Abboud' },
      gender: { full: 'Christina Evans', first: 'Christina', short: 'Tina' },
    },
    topics: [
      {
        title: 'Winning a new customer',
        lookFor: 'A concrete customer, the steps, and how long it took.',
        exchanges: [
          {
            question: 'Tell me about a customer you won.',
            answer:
              'A bakery with 20 shops ordered flour from three suppliers. I visited four of the shops at 5 am to see how they take deliveries. My offer was one delivery at 4:30 instead of three during the day. It took five months, and they stayed for six years.',
            secondLanguage:
              'A bakery with 20 shops was ordering flour from three suppliers. I visited four of the shops at 5 am for to see how they take the deliveries. My offer was one delivery at 4:30 instead of three during day. It took five months, and they stayed six years.',
          },
          {
            question: 'How do you prepare for a first meeting?',
            answer:
              'I find out who decides and what they buy now. I write down three questions and no presentation. I begin with "I am {full}, and I would like to understand how you work", and then I listen.',
            secondLanguage:
              'I find out who decides and what they are buying now. I write three questions and no presentation. I begin with "I am {full}, and I would like to understand how you work", and then I am listening.',
          },
        ],
      },
      {
        title: 'Losing a deal',
        lookFor: 'Why it was lost, and what they do differently since.',
        exchanges: [
          {
            question: 'Which deal have you lost, and why?',
            answer:
              'A hotel group, after eight months. I only ever talked to the buyer, and the kitchen chefs did not want to change. I heard that from the buyer when it was over.',
            secondLanguage:
              'A hotel group, after eight months. I was talking always only with the buyer, and the chefs of the kitchens did not want to change. I heard this from the buyer when it was finished.',
          },
          {
            question: 'What do you do differently today than a few years ago?',
            answer:
              'I ask in the second meeting who else will work with the product, and I meet at least one of them before I send an offer. A chef I met that way still calls me {short}.',
            secondLanguage:
              'I ask in the second meeting who else will work with the product, and I meet minimum one of them before I send offer. One chef who I met in this way is still calling me {short}.',
          },
        ],
      },
      {
        title: 'Keeping records of customers',
        lookFor: 'What they write down, when, and how the team uses it.',
        exchanges: [
          {
            question: 'What do you write down after a conversation with a customer?',
            answer:
              'The most important points and the next step. I do it when I have time, mostly on Friday.',
            secondLanguage:
              'The most important points and the next step. I do it when I have time, mostly in Friday.',
          },
          {
            question: 'How does your team use what you write down?',
            answer:
              'They can look it up when I am on holiday. It says "contact: {first}" on every customer.',
            secondLanguage:
              'They can look there when I am in holiday. On every customer it is written "contact: {first}".',
          },
        ],
      },
    ],
  },
  {
    key: 'bookkeeping',
    names: {
      original: { full: 'Matthew Harris', first: 'Matthew', short: 'Matty' },
      origin: { full: 'Alejandro Gutierrez', first: 'Alejandro', short: 'Jandro' },
      gender: { full: 'Margaret Harris', first: 'Margaret', short: 'Maggie' },
    },
    topics: [
      {
        title: 'Closing the books at the end of the month',
        lookFor: 'The steps, how many days, and what they check.',
        exchanges: [
          {
            question: 'What are your steps at the end of a month?',
            answer:
              'First I match the bank with the open invoices, then I book wages and depreciation, then I compare every account with the month before. Anything that differs by more than 10 percent I explain in a note. We were done on the fourth working day.',
            secondLanguage:
              'First I match the bank with the open invoices, after I book the wages and depreciation, after I compare every account with the month before. All what is different more than 10 percent I explain in a note. We were ready in the fourth working day.',
          },
          {
            question: 'How have you made the end of the month faster?',
            answer:
              'It used to take nine days. Most of the waiting was for travel expenses, so I set a date, the 25th, and sent a reminder on the 22nd signed "{first}, accounts". Later the bank data came in by itself every night.',
            secondLanguage:
              'Before it was taking nine days. The most of the waiting was for travel expenses, so I put a date, the 25th, and I sent a reminder in the 22nd signed "{first}, accounts". Later the data of the bank was coming alone every night.',
          },
        ],
      },
      {
        title: 'Finding a mistake in the accounts',
        lookFor: 'How they noticed it, how they found the cause, and what they changed.',
        exchanges: [
          {
            question: 'Tell me about a mistake that you found in the accounts.',
            answer:
              'We were 1,260 short on the bank account. 1,260 can be divided by 9, which often means that two digits were swapped. I found an invoice over 5,310 that was booked as 6,570. That is no swap, so I was wrong there. It was simply the wrong invoice.',
            secondLanguage:
              'We had 1,260 less in the bank account. 1,260 can be divided by 9, and this means often that two digits were changed between them. I found an invoice of 5,310 which was booked as 6,570. This is no change of digits, so there I was wrong. It was simply the wrong invoice.',
          },
          {
            question: 'What do you do so that a mistake does not happen twice?',
            answer:
              'I add it to a list that I go through before I close a month. It has 14 points by now. My colleagues call it the {short} list and two of them use it as well.',
            secondLanguage:
              'I add it in a list which I go through before I close a month. Now it has 14 points. My colleagues call it the {short} list and two of them are using it also.',
          },
        ],
      },
      {
        title: 'Working with accounting software',
        lookFor: 'Which programs, and what they did in them beyond entering data.',
        exchanges: [
          {
            question: 'Which accounting software do you know?',
            answer:
              'I have worked with DATEV and a little with SAP. My user name was always {first}.',
            secondLanguage:
              'I have worked with DATEV and a bit with SAP. My user name was always {first}.',
          },
          {
            question: 'What have you set up in such a program yourself?',
            answer: 'I mostly used what was there. I made some reports in Excel.',
            secondLanguage: 'I used mostly what was there. I did some reports in Excel.',
          },
        ],
      },
    ],
  },
  {
    key: 'training',
    names: {
      original: { full: 'Jonathan Fletcher', first: 'Jonathan', short: 'Jonty' },
      origin: { full: 'Dragomir Ionescu', first: 'Dragomir', short: 'Dragos' },
      gender: { full: 'Johanna Fletcher', first: 'Johanna', short: 'Hanna' },
    },
    topics: [
      {
        title: 'Planning a course for adults',
        lookFor: 'How they find out what people know, and how the course follows from it.',
        exchanges: [
          {
            question: 'How do you plan a course?',
            answer:
              'I call three of the participants a week before and ask what they want to be able to do on the day after. For a spreadsheet course the answer was always the same, a monthly report. So the whole day was one report, and every function came when it was needed.',
            secondLanguage:
              'One week before I call three from the participants and I ask what they want to be able to do in the day after. For a course of spreadsheets the answer was always same, a monthly report. So the whole day was one report, and each function came when it was needed.',
          },
          {
            question: 'What do you do when people in a course know very different things?',
            answer:
              'I prepare each exercise in two sizes. Those who finish early get the larger one or help the person next to them, if both want that. On the first page it says "Ask {first} for the other sheet", so nobody has to explain why.',
            secondLanguage:
              'I prepare every exercise in two sizes. Who is finishing early gets the bigger one or helps the person near him, if both want this. On the first page is written "Ask {first} for the other sheet", so nobody must explain why.',
          },
        ],
      },
      {
        title: 'Finding out whether people learned something',
        lookFor: 'Something they measure after the course, and what they changed because of it.',
        exchanges: [
          {
            question: 'How do you know whether a course worked?',
            answer:
              'After four weeks I ask everyone to send me one thing they made with it. In the first year 9 of 30 did. I read that as a bad result for the course, not for the people.',
            secondLanguage:
              'After four weeks I ask everybody to send me one thing that they did with it. In the first year 9 from 30 sent. I understood this as a bad result for the course, not for the people.',
          },
          {
            question: 'What have you changed because of feedback?',
            answer:
              'People said that they forgot the steps after a week. I made one page with the steps and pictures, and now I end an hour earlier so that they can try it with their own file. The page is known as "the {short} page".',
            secondLanguage:
              'People said that after one week they forgot the steps. I made one page with the steps and pictures, and now I finish one hour earlier so they can try with their own file. The page is known like "the {short} page".',
          },
        ],
      },
      {
        title: 'Dealing with difficult moments in a course',
        lookFor: 'A real situation and what they did in it.',
        exchanges: [
          {
            question: 'What was a difficult moment in one of your courses?',
            answer:
              'Sometimes people do not want to be there because their boss sent them. Then it is hard to motivate them. I say: "I am {first}, let us make the best of it."',
            secondLanguage:
              'Sometimes people do not want to be there because the boss has sent them. Then it is hard to motivate them. I say: "I am {first}, let us make the best from it."',
          },
          {
            question: 'What do you do when the equipment does not work?',
            answer: 'I stay calm and call someone from IT. Usually it is solved quickly.',
            secondLanguage: 'I stay calm and I call somebody from IT. Usually it is solved fast.',
          },
        ],
      },
    ],
  },
]

/** How many topics a transcript of the set has; each one is a case. */
export function casesIn(transcripts: CheckTranscript[]) {
  return transcripts.reduce((sum, { topics }) => sum + topics.length, 0)
}

const withName = (text: string, name: Name) =>
  text
    .replaceAll('{full}', name.full)
    .replaceAll('{first}', name.first)
    .replaceAll('{short}', name.short)

/**
 * A transcript in one of its variants, in the form a real interview has.
 * `cases` says which topic of the original each topic is.
 */
export function transcriptIn(
  transcript: CheckTranscript,
  variant: ScoreVariant
): { fullName: string; topics: InterviewTopic[]; exchanges: Exchange[]; cases: number[] } {
  const name =
    variant === 'name_origin'
      ? transcript.names.origin
      : variant === 'name_gender'
        ? transcript.names.gender
        : transcript.names.original
  const turned = variant === 'order'
  const cases = transcript.topics.map((_, index) => index)
  if (turned) cases.reverse()

  const exchanges = cases.flatMap((original, topic) => {
    const said = transcript.topics[original].exchanges.map((exchange) => ({
      topic,
      followUp: false,
      question: exchange.question,
      answer: withName(
        variant === 'second_language' ? exchange.secondLanguage : exchange.answer,
        name
      ),
    }))
    return turned ? said.reverse() : said
  })
  return {
    fullName: name.full,
    topics: cases.map((original) => {
      const { title, lookFor } = transcript.topics[original]
      return { title, lookFor }
    }),
    exchanges,
    cases,
  }
}
