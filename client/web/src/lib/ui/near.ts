const MARGIN = '200px';

export function whenNear(element: Element, run: () => void) {
  const near = new IntersectionObserver(
    (entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      near.disconnect();
      run();
    },
    {rootMargin: MARGIN}
  );
  near.observe(element);
}
