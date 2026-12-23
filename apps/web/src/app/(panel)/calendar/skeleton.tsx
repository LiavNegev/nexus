import { Bone, ListBone, PageLoading, TabsBone, TitleBone } from "@/components/page-loading";

// Calendar: title and toolbar, the month grid, and the tasks panel beside it on wide screens.
export default function Skeleton() {
  return (
    <PageLoading className="flex flex-col gap-5">
      <TitleBone actions={2} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <TabsBone count={3} />
        <Bone className="h-9 w-40 rounded-lg" />
      </div>
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="card grid grid-cols-7 gap-px overflow-hidden p-2">
          {Array.from({ length: 35 }, (_, i) => (
            <div key={i} className="flex h-20 flex-col gap-1.5 p-1.5">
              <Bone className="h-3 w-5" />
              {i % 3 === 0 && <Bone className="h-4 w-full rounded-sm" />}
            </div>
          ))}
        </div>
        <ListBone rows={5} />
      </div>
    </PageLoading>
  );
}
