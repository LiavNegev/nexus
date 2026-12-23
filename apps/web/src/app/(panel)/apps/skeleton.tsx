import { Bone, GridBone, PageLoading, TitleBone } from "@/components/page-loading";

// App store: title, search, the installed apps, then the catalogue grid.
export default function Skeleton() {
  return (
    <PageLoading className="flex flex-col gap-6">
      <TitleBone />
      <Bone className="h-10 w-full max-w-md rounded-lg" />
      <GridBone count={2} className="md:grid-cols-2 xl:grid-cols-2" />
      <GridBone count={6} />
    </PageLoading>
  );
}
