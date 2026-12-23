import { Bone, PageLoading, TabsBone, TitleBone } from "@/components/page-loading";

// Smart home: share button on the end side, then a grid of device tiles.
export default function Skeleton() {
  return (
    <PageLoading className="flex flex-col gap-3">
      <div className="flex justify-end">
        <Bone className="h-10 w-24 rounded-lg" />
      </div>
      <TitleBone />
      <TabsBone count={4} />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {Array.from({ length: 8 }, (_, i) => (
          <div key={i} className="card flex flex-col gap-3 p-4">
            <Bone className="size-9 rounded-lg" />
            <Bone className="h-4 w-2/3" />
            <Bone className="h-3 w-1/3" />
          </div>
        ))}
      </div>
    </PageLoading>
  );
}
