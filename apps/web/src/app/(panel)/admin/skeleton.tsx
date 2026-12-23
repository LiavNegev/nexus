import { ListBone, PageLoading, TabsBone, TitleBone } from "@/components/page-loading";

// Admin: tabs (users, invites, audit), then the user list.
export default function Skeleton() {
  return (
    <PageLoading className="flex flex-col gap-5">
      <TitleBone />
      <TabsBone count={3} />
      <ListBone rows={6} leading="icon" />
    </PageLoading>
  );
}
