import { useState } from 'react'

/**
 * Plays a stored recording. It loads nothing before somebody presses play,
 * and keeps the link it began with: every visit brings a new one, and
 * changing it would start the video again.
 */
export default function VideoPlayer(props: { url: string; label: string }) {
  const [url] = useState(props.url)
  const [failed, setFailed] = useState(false)
  return (
    <div className="space-y-2">
      <video
        controls
        playsInline
        preload="none"
        controlsList="nodownload"
        src={url}
        aria-label={props.label}
        onError={() => setFailed(true)}
        onPlaying={() => setFailed(false)}
        className="aspect-[4/3] w-full max-w-md rounded-md bg-slate-900"
      />
      {failed ? (
        <p role="alert" className="text-sm text-red-700">
          This does not play. Links to recordings work for an hour, so reload the page first. If
          that does not help, your browser cannot play this kind of recording: try a current Chrome,
          Edge or Firefox. That has nothing to do with the person who recorded it.
        </p>
      ) : null}
    </div>
  )
}
