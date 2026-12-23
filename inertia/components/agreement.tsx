/** A text to sign for a project, as both sides read it. */
export type AgreementData = {
  version: number
  company: string
  client: string | null
  project: string
  person: string
  title: string
  html: string
  statement: string
}

/** On the page where it is signed, and on paper. */
export function AgreementDocument({ document }: { document: AgreementData }) {
  return (
    <article className="break-words">
      <p className="mb-4 text-sm text-slate-600">
        Between <strong>{document.company}</strong>
        {document.client ? ` (for ${document.client})` : ''} and <strong>{document.person}</strong>,
        for the project {document.project}. Version {document.version}.
      </p>
      <div
        className="prose-job space-y-3 text-slate-800"
        dangerouslySetInnerHTML={{ __html: document.html }}
      />
    </article>
  )
}
