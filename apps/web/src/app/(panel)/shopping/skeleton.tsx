import { Bone, ListBone, PageLoading, TabsBone, TitleBone } from "@/components/page-loading";

// Shopping: title with share/store-mode buttons, the add-item field, then the list.
export default function Skeleton() {
  return (
    <PageLoading className="flex flex-col gap-5">
      <TitleBone actions={2} />
      <Bone className="h-11 w-full rounded-lg" />
      <TabsBone count={4} />
      <ListBone rows={8} />
    </PageLoading>
  );
}
