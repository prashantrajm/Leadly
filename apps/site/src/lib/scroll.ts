// Runs `update` now and once per frame while the page scrolls or resizes.
// Does nothing under reduced motion, so markup must read well untouched.
export function onScroll(update: () => void) {
	if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
	let queued = false;
	const schedule = () => {
		if (queued) return;
		queued = true;
		requestAnimationFrame(() => {
			queued = false;
			update();
		});
	};
	window.addEventListener("scroll", schedule, { passive: true });
	window.addEventListener("resize", schedule);
	update();
}
