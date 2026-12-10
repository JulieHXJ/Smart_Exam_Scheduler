import { useI18n } from "@/features/language/language";
import { useState } from "react";
import { Notice } from "./fields";
import type { Room } from "./model";
import { sortRows, useListControls, type SortOption } from "./list-controls";
import { DetailsSheet, ListToolbar, RecordRow } from "./ReferenceRows";
import { useWorkspace } from "./store";

const SORTS = {
  room: { label: "Room", value: (room) => room.code || room.name },
  capacity: { label: "Default capacity", value: (room) => room.capacity },
  equipment: { label: "Equipment", value: (room) => room.equipment },
} satisfies Record<string, SortOption<Room>>;

/** "alte Mensa" is stored with the same code and name; show it once. */
function roomName(room: Room) {
  return room.code.toLowerCase() === room.name.toLowerCase() ? room.name : `${room.name} (${room.code})`;
}

export function RoomList({ canEdit }: { canEdit: boolean }) {
  const { t } = useI18n();
  const rooms = useWorkspace((state) => state.reference.rooms);
  const controls = useListControls<keyof typeof SORTS>("room");
  const [opened, setOpened] = useState<string>();
  const shown = sortRows(rooms.filter((room) => controls.matches([room.code, room.name, room.equipment])),
    SORTS[controls.sortKey], controls.ascending, (room) => room.code || room.name);
  const room = rooms.find((item) => item.code === opened);

  return <section className="grid gap-3" aria-label={t("Rooms")}>
    <ListToolbar controls={controls} sorts={SORTS} count={t("{count} rooms", { count: shown.length })}
      placeholder={t("Search rooms or equipment")} searchLabel={t("Search rooms")} />
    {shown.length ? <ul className="divide-y overflow-hidden rounded-lg border bg-card">
      {shown.map((room) => {
        const seats = t("{count} seats", { count: room.capacity });
        const meta = [room.equipment, room.digital && t("Digital room")].filter(Boolean).join(" · ");
        return <RecordRow key={room.code} onOpen={() => setOpened(room.code)}
          aside={<span className="text-sm text-foreground">{seats}</span>}>
          <span className="text-sm font-medium">{roomName(room)}</span>
          {meta && <span className="hidden text-xs text-muted-foreground sm:block">{meta}</span>}
          <span className="text-xs text-muted-foreground tabular-nums sm:hidden">{[meta, seats].filter(Boolean).join(" · ")}</span>
        </RecordRow>;
      })}
    </ul> : <Notice>{controls.query ? t("No rooms match your search.") : t("No records yet. Use “Import data” to add a file.")}</Notice>}
    {room && <DetailsSheet key={opened} title={roomName(room)} description={t("{count} seats", { count: room.capacity })}
      editLabel={t("Edit room")} canEdit={canEdit} entry={{ kind: "rooms", row: room }}
      details={[
        ["Room code", room.code],
        ["Room name", room.name],
        ["Default capacity", room.capacity],
        ["Equipment or room type", room.equipment || "—"],
        ["Digital room", room.digital ? t("Yes") : t("No")],
      ]}
      onSaved={(saved) => setOpened(saved.row.code)} onClose={() => setOpened(undefined)} />}
  </section>;
}
