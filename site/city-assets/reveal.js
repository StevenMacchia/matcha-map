// City pages: scroll reveals (site/city-assets/motion.css does the easing). Marks <html class="rv"> and adds "in" to each [data-rv]
// and [data-rv-list] block as it comes into view. Blocks already on screen are marked first, so nothing that is showing blinks out.
// With no JS, no IntersectionObserver or prefers-reduced-motion it does nothing, and every block is simply there.
(function () {
  if (!("IntersectionObserver" in window) || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  var els = document.querySelectorAll("[data-rv],[data-rv-list]"), h = innerHeight, i;
  var io = new IntersectionObserver(function (es) {
    es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); } });
  }, { rootMargin: "0px 0px -8% 0px" });
  for (i = 0; i < els.length; i++) {
    if (els[i].getBoundingClientRect().top < h) els[i].classList.add("in"); else io.observe(els[i]);
  }
  document.documentElement.classList.add("rv");
})();
