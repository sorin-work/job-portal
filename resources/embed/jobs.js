/* A company's open jobs on its own site, in a frame. Sets nothing on the page but that frame. */
;(function () {
  var script = document.currentScript
  var company = script && script.getAttribute('data-company')
  if (!company) return

  var lists = new URL(script.src).origin + '/embed/'
  var link = script.previousElementSibling
  if (!link || String(link.href).indexOf(lists) !== 0) link = null

  var frame = document.createElement('iframe')
  frame.src =
    lists +
    encodeURIComponent(company) +
    (script.getAttribute('data-theme') === 'dark' ? '?theme=dark' : '')
  frame.title = script.getAttribute('data-title') || 'Open jobs'
  frame.style.cssText = 'display:block;width:100%;height:0;border:0'

  // The first height is also the sign that the site lets the frame load.
  // Until then the link stays.
  window.addEventListener('message', function (event) {
    if (event.source !== frame.contentWindow) return
    var height = event.data && event.data.jobPortalHeight
    if (typeof height !== 'number' || !(height > 0)) return
    frame.style.height = Math.min(Math.ceil(height), 20000) + 'px'
    if (link) link.remove()
    link = null
  })
  script.parentNode.insertBefore(frame, script)
})()
