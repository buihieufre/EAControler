"use client";

import type { BrokerServerItem } from "@/lib/client/types";

/**
 * Datalist pair for a broker/server combobox: the paired <Input> keeps
 * `list={brokerListId}` / `list={serverListId}`. Typing a brand-new value is
 * always allowed; it is saved into the catalog when the bot/template is
 * created. Servers narrow to the selected broker's known servers when the
 * broker matches a saved pair.
 */
export function BrokerServerDatalists({
  idPrefix,
  items,
  broker,
}: {
  idPrefix: string;
  items: BrokerServerItem[];
  broker: string;
}) {
  const brokers = Array.from(new Set(items.map((item) => item.broker))).sort((a, b) =>
    a.localeCompare(b),
  );
  const serversForBroker = items.filter((item) => item.broker === broker).map((item) => item.server);
  const servers = (serversForBroker.length > 0 ? serversForBroker : items.map((item) => item.server))
    .filter((value, index, all) => all.indexOf(value) === index)
    .sort((a, b) => a.localeCompare(b));

  return (
    <>
      <datalist id={`${idPrefix}-brokers`}>
        {brokers.map((value) => (
          <option key={value} value={value} />
        ))}
      </datalist>
      <datalist id={`${idPrefix}-servers`}>
        {servers.map((value) => (
          <option key={value} value={value} />
        ))}
      </datalist>
    </>
  );
}
