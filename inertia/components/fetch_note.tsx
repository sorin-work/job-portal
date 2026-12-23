/**
 * On both forms that send an application. `insertApplication` marks what is
 * sent with it as `fetchable`; keep the two together.
 */
export default function FetchNote({ company }: { company: string }) {
  return (
    <p className="text-xs text-slate-500">
      {company} may fetch this application with your CV into a hiring system of its own. If you
      delete your account here, we let that system know, but only {company} can delete the copy in
      it. Your name, the advert and the stage of your application may also be posted in a chat of
      its team, such as Slack or Microsoft Teams, where only {company} can delete them.
    </p>
  )
}
