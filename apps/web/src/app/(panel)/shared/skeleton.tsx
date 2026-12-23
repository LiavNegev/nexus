import { Bone, GridBone, ListBone, PageLoading, TitleBone } from "@/components/page-loading";

// Shared area: "shared with me" cards, then "shared by me" rows.
export default function Skeleton() {
  return (
    <PageLoading className="flex flex-col gap-8">
      <TitleBone subtitle />
      <section className="flex flex-col gap-4">
        <Bone className="h-6 w-40" />
        <GridBone count={3} className="lg:grid-cols-3" />
      </section>
      <section className="flex flex-col gap-3">
        <Bone className="h-6 w-40" />
        <ListBone rows={4} leading="icon" />
      </section>
    </PageLoading>
  );
}
