import { questionKey, questionProblem, type SkillQuestionInput } from './skill_tests.js'

/**
 * A file of questions for a skill test, as plain text:
 *
 *   ## What does `typeof null` give?
 *   - [x] "object"
 *   - [ ] "null"
 *
 * A question starts with "## " and goes on, over several lines and code
 * between ``` if need be, until its first answer. "[x]" marks a right one.
 * Lines before the first question are notes for people.
 */

export type FileProblem = { line: number; message: string }

export function parseQuestionFile(text: string): {
  questions: SkillQuestionInput[]
  problems: FileProblem[]
} {
  if (text.includes('\0')) {
    return { questions: [], problems: [{ line: 1, message: 'This is not a text file.' }] }
  }
  const found: Array<SkillQuestionInput & { line: number }> = []
  const problems: FileProblem[] = []
  let current: (SkillQuestionInput & { line: number }) | null = null
  let inCode = false

  const lines = text.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/)
  for (const [index, line] of lines.entries()) {
    const inPrompt = current !== null && current.options.length === 0
    if (inPrompt && /^\s*```[^`]*$/.test(line)) inCode = !inCode

    const heading = !inCode && line.match(/^##\s+(.*)$/)
    if (heading) {
      current = { prompt: heading[1], options: [], line: index + 1 }
      found.push(current)
      continue
    }
    if (!current) continue
    const option = !inCode && line.match(/^\s*[-*]\s+\[([ xX])\]\s+(.*)$/)
    if (option) {
      current.options.push({ text: option[2].trim(), right: option[1] !== ' ' })
    } else if (inPrompt) {
      current.prompt += `\n${line}`
    } else if (line.trim()) {
      problems.push({
        line: index + 1,
        message: 'Expected an answer such as "- [ ] text", or "## " and the next question.',
      })
    }
  }
  if (inCode && current) {
    problems.push({ line: current.line, message: 'The code (```) of this question has no end.' })
  }
  if (!found.length)
    problems.push({ line: 1, message: 'There is no question: start it with "## ".' })

  const seen = new Map<string, number>()
  const questions = found.map(({ line, prompt, options }) => {
    const question = { prompt: prompt.trim(), options }
    const key = questionKey(prompt)
    const problem = questionProblem(question)
    if (problem) problems.push({ line, message: problem })
    else if (seen.has(key)) {
      problems.push({ line, message: `The same question is on line ${seen.get(key)}.` })
    }
    seen.set(key, line)
    return question
  })
  return { questions, problems: problems.sort((a, b) => a.line - b.line) }
}
