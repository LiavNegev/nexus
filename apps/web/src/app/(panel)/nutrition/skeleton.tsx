import { Bone, CardBone, PageLoading, TabsBone, TitleBone } from "@/components/page-loading";

// Nutrition day: tabs and day picker, the totals card with macro bars, one card per meal.
export default function Skeleton() {
  return (
    <PageLoading className="flex flex-col gap-5">
      <TitleBone actions={1} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <TabsBone count={3} />
        <Bone className="h-9 w-44 rounded-lg" />
      </div>
      <div className="card flex flex-col gap-4 p-4">
        <Bone className="h-8 w-40" />
        <div className="grid grid-cols-3 gap-4">
          <Bone className="h-2.5 w-full rounded-full" />
          <Bone className="h-2.5 w-full rounded-full" />
          <Bone className="h-2.5 w-full rounded-full" />
        </div>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <CardBone lines={2} />
        <CardBone lines={2} />
        <CardBone lines={2} />
        <CardBone lines={2} />
      </div>
    </PageLoading>
  );
}
