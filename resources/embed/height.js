/* Inside the frame: tells the page around it how high the list is, and nothing else. */
;(function () {
  if (window.parent === window) return
  new ResizeObserver(function () {
    var height = Math.ceil(document.documentElement.getBoundingClientRect().height)
    window.parent.postMessage({ jobPortalHeight: height }, '*')
  }).observe(document.documentElement)
})()
