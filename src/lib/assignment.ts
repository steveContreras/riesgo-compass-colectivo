type Me = { id: string; isAdmin: boolean; isStaff: boolean };
type Item = { assigned_to: string | null };

/** True when another analyst has the item: an analyst then only reads it. Administrators always can act. The database refuses the same actions. */
export const takenByOther = (item: Item, me: Me) => me.isStaff && !me.isAdmin && !!item.assigned_to && item.assigned_to !== me.id;

/** Matches the "Asignado a" filter: empty = all, "none" = unassigned, "mine", or a staff member's id. */
export const matchesAssigned = (filter: string | undefined, assignedTo: string | null | undefined, myId: string) =>
  !filter || (filter === "none" ? !assignedTo : filter === "mine" ? assignedTo === myId : assignedTo === filter);
