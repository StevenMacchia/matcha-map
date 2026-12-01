// Scroll reveal for the city-page mocks (about 600 bytes). It marks <html class="rv">, then adds "in" to each [data-rv] and [data-rv-list]
// as it comes into view; assets/motion.css does the easing. With no JS, no IntersectionObserver or prefers-reduced-motion, it does
// nothing and every element is simply there.
(() => {
  if (!("IntersectionObserver" in window) || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  document.documentElement.classList.add("rv");
  const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); } }), { rootMargin: "0px 0px -8% 0px" });
  document.querySelectorAll("[data-rv],[data-rv-list]").forEach((el) => io.observe(el));
})();
