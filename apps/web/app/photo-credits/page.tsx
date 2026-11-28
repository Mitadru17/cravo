import Link from "next/link";
import credits from "../../../api/cravo/data/food-images.json";

export default function PhotoCredits() {
  return <main className="photo-credits">
    <Link className="text-button" href="/recipes">Back to Discover</Link>
    <h1>Food photo credits</h1>
    <p>Cravo resized or converted these photographs for the catalogue. Each image retains its listed licence.</p>
    <ul className="work-rows">{Object.entries(credits).map(([path, credit]) => <li key={path}>
      <span><strong>{path.split("/").pop()?.replace(/\.webp$/, "").replace(/-/g, " ")}</strong>
        <small>{credit.author}</small></span>
      <a className="text-button" href={credit.source} target="_blank" rel="noreferrer">Original image</a>
      <a className="text-button" href={credit.license_url} target="_blank" rel="noreferrer">{credit.license}</a>
    </li>)}</ul>
  </main>;
}
