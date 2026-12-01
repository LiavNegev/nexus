import { finishTrip } from "@panel/core/shopping-store";
import { getDb } from "@panel/db";
import { shoppingResponse } from "@/lib/shopping-api";
import { withUser } from "@/lib/session";

/** Ends the trip: items in the cart are recorded as bought and leave the list. */
export function POST() {
  return withUser(async (user) => {
    await finishTrip(getDb(), user.id);
    return shoppingResponse(user.id);
  });
}
