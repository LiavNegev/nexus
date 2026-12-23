import { Bone, PageLoading, TitleBone } from "@/components/page-loading";

// Notifications: title with "mark all read", then one card per notification.
export default function Skeleton() {
  return (
    <PageLoading className="flex flex-col gap-5">
      <TitleBone actions={1} />
      <div className="flex flex-col gap-2">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="card flex items-start gap-3 p-4">
            <Bone className="mt-1.5 size-2.5 shrink-0 rounded-full" />
            <div className="flex flex-1 flex-col gap-2">
              <Bone className={i % 2 ? "h-4 w-1/2" : "h-4 w-2/3"} />
              <Bone className="h-3 w-24" />
            </div>
          </div>
        ))}
      </div>
    </PageLoading>
  );
}
