import vine, { SimpleMessagesProvider } from '@vinejs/vine'
import { QUESTION_LIMITS } from '#domain/advert_questions'

const { question, answer } = QUESTION_LIMITS

const text = ({ min, max }: { min: number; max: number }) =>
  vine.string().trim().minLength(min).maxLength(max)

const messages = new SimpleMessagesProvider({
  'question.required': 'Write your question first.',
  'question.minLength': 'Write a whole question.',
  'question.maxLength': 'Write {{ max }} characters at most.',
  'answer.required': 'Write an answer first.',
  'answer.minLength': 'Write an answer first.',
  'answer.maxLength': 'Write {{ max }} characters at most.',
  'on.required': 'Choose on or off.',
})

export const questionValidator = vine.compile(vine.object({ question: text(question) }))
questionValidator.messagesProvider = messages

/** `question` is what will stand on the advert, and only needed when it is published. */
export const teamAnswerValidator = vine.compile(
  vine.object({
    answer: text(answer),
    publish: vine.boolean().optional(),
    question: text(question).optional().requiredWhen('publish', '=', true),
  })
)
teamAnswerValidator.messagesProvider = messages

export const publishedAnswerValidator = vine.compile(
  vine.object({ question: text(question), answer: text(answer) })
)
publishedAnswerValidator.messagesProvider = messages

export const machineSwitchValidator = vine.compile(vine.object({ on: vine.boolean() }))
machineSwitchValidator.messagesProvider = messages
