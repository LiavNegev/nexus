import { finishTrip } from "@panel/core/shopping-store";
import { getDb } from "@panel/db";
import { shoppingResponse } from "@/lib/shopping-api";
import { withModule } from "@/lib/session";

/** Ends the trip: items in the cart are recorded as bought and leave the list. */
export function POST(request: Request) {
  return withModule(request, "shopping", "edit", async ({ access }) => {
    await finishTrip(getDb(), access.ownerId);
    return shoppingResponse(access.ownerId);
  });
}
