// City pages. 1) The phone's map bar (.cv-sticky) comes in ("on") only when neither the lede's own map button nor the page's foot is on screen, so it
// never sits over the words it would repeat. 2) Scroll reveals (motion.css does the easing): marks <html class="rv"> and adds "in" to each
// [data-rv] and [data-rv-list] as it comes into view; blocks already on screen are marked first, so nothing blinks out. With no JS,
// no IntersectionObserver or prefers-reduced-motion there are no reveals, and every block is simply there.
(function () {
  if (!("IntersectionObserver" in window)) return;
  var bar = document.querySelector(".cv-sticky"), seen = {};
  if (bar) {
    var watch = [document.querySelector(".door"), document.querySelector(".foot")].filter(Boolean);
    var so = new IntersectionObserver(function (es) {
      es.forEach(function (e) { seen[e.target.className] = e.isIntersecting; });
      bar.classList.toggle("on", !Object.keys(seen).some(function (k) { return seen[k]; }));
    });
    watch.forEach(function (el) { so.observe(el); });
  }
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  var els = document.querySelectorAll("[data-rv],[data-rv-list]"), h = innerHeight, i;
  var io = new IntersectionObserver(function (es) {
    es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); } });
  }, { rootMargin: "0px 0px -8% 0px" });
  for (i = 0; i < els.length; i++) {
    if (els[i].getBoundingClientRect().top < h) els[i].classList.add("in"); else io.observe(els[i]);
  }
  document.documentElement.classList.add("rv");
})();
