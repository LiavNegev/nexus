import type { Metadata } from "next";
import { getServerOverview } from "@/lib/server-data";
import { ContainerDetail } from "./container-detail";

type Props = { params: Promise<{ name: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: decodeURIComponent((await params).name) };
}

export default async function ContainerPage({ params }: Props) {
  const name = decodeURIComponent((await params).name);
  return <ContainerDetail name={name} initial={await getServerOverview()} />;
}
