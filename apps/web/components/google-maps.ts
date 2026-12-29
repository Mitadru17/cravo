/** Official Google Maps Embed API search URL. Use only a restricted, browser-visible Embed key. */
export function googleEmbedUrl(key:string, query:string, zoom:number, centre?:{lat:number;lon:number}) {
  const parameters = new URLSearchParams({key, q:query, zoom:String(zoom), region:"IN", language:"en"});
  if (centre) parameters.set("center", centre.lat.toFixed(3) + "," + centre.lon.toFixed(3));
  return "https://www.google.com/maps/embed/v1/search?" + parameters;
}
