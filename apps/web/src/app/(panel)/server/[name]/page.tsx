import type { Metadata } from "next";
import { getServerOverview } from "@/lib/server-data";
import { requireAdmin } from "@/lib/session";
import { ContainerDetail } from "./container-detail";
import { deferPage } from "@/lib/defer-page";
import Skeleton from "./skeleton";

type Props = { params: Promise<{ name: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: decodeURIComponent((await params).name) };
}

async function ContainerPage({ params }: Props) {
  await requireAdmin();
  const name = decodeURIComponent((await params).name);
  return <ContainerDetail name={name} initial={await getServerOverview()} />;
}

// Sent whole when ready within 200 ms; otherwise its skeleton first (lib/defer-page.tsx).
export default deferPage(ContainerPage, <Skeleton />);
