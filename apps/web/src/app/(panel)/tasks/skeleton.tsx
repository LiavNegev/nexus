import { Bone, ListBone, PageLoading, TabsBone, TitleBone } from "@/components/page-loading";

// Tasks: title with share button, the list picker, then the tasks.
export default function Skeleton() {
  return (
    <PageLoading className="flex max-w-2xl flex-col gap-4">
      <TitleBone actions={1} />
      <TabsBone count={3} />
      <Bone className="h-11 w-full rounded-lg" />
      <ListBone rows={7} />
    </PageLoading>
  );
}
