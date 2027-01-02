// Image preloader for canvas drawing.
export const loadImage = src => new Promise(res => {
  if (!src) return res(null);
  const i = new Image();
  if (/^https?:\/\//.test(src)) i.crossOrigin = "anonymous";
  i.onload = () => res(i);
  i.onerror = () => res(null);
  i.src = src;
});
