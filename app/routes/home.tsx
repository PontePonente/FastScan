import type { Route } from "./+types/home";
import { App } from "../App";

export function meta({}: Route.MetaArgs) {
  return [
    { title: "One Studio Editor" },
    { name: "description", content: "One Studio Editor" },
  ];
}

export default function Home() {
  return <App />;
}
