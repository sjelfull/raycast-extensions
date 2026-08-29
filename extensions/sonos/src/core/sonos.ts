import { Toast, showToast } from "@raycast/api";
import { SonosDevice, SonosManager } from "@svrooij/sonos";
import { SonosState } from "@svrooij/sonos/lib/models/sonos-state";
import { ZoneGroup } from "@svrooij/sonos/lib/models/zone-group";
import * as storage from "./storage";

// Raycast commands can run in separate processes, so disable the SDK's service
// event subscriptions before SonosManager adds listeners in @svrooij/sonos.
process.env.SONOS_DISABLE_EVENTS = "true";

export async function formatPlayingState(state: SonosState | null): Promise<string | null> {
  const playing = await isPlaying();
  const icon = playing ? `▶︎` : `⏸︎`;

  if (state === null) {
    return null;
  }

  // This means some kind of track is playing
  if (state.mediaInfo.CurrentURIMetaData === undefined) {
    const track = state.positionInfo.TrackMetaData;

    if (typeof track === "string") {
      return `${icon} ${track}`;
    }

    return `${icon} ${track.Title} - ${track.Artist}`;
  }

  // This means some kind of radio is playing
  const media = state.mediaInfo.CurrentURIMetaData;

  if (typeof media === "string") {
    return `${icon} ${media}`;
  }

  return `${icon} ${media.Title}`;
}

let manager: SonosManager | null = null;

export type Speaker = {
  name: string;
  uuid: string;
  groupName: string;
  isCoordinator: boolean;
};

export async function getManager() {
  if (manager === null) {
    const next = new SonosManager();
    await next.InitializeWithDiscovery(3);
    manager = next;
  }

  return manager;
}

async function getZoneGroups(): Promise<ZoneGroup[]> {
  const manager = await getManager();
  const device = getDiscoveredDevices(manager)[0];

  if (device === undefined) {
    return [];
  }

  // Events are disabled, so cached GroupName on Devices is missing or
  // stale. ZoneGroupTopology is a live query shared by speaker and group lists.
  return device.ZoneGroupTopologyService.GetParsedZoneGroupState();
}

function getDiscoveredDevices(manager: SonosManager): SonosDevice[] {
  try {
    return manager.Devices;
  } catch (error) {
    if (error instanceof Error && error.message.includes("No Devices available")) {
      return [];
    }

    throw error;
  }
}

export async function getSpeakers(): Promise<Speaker[]> {
  const zones = await getZoneGroups();

  return zones
    .flatMap((zone) =>
      zone.members
        .filter((member) => member.Invisible !== true)
        .map((member) => ({
          name: member.name,
          uuid: member.uuid,
          groupName: zone.name,
          isCoordinator: member.uuid === zone.coordinator.uuid,
        })),
    )
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function joinSpeakerToGroup(speakerUuid: string, otherDeviceName: string): Promise<boolean> {
  const device = await getDeviceByUuid(speakerUuid);
  return device.JoinGroup(otherDeviceName);
}

export async function ungroupSpeaker(speakerUuid: string): Promise<void> {
  const device = await getDeviceByUuid(speakerUuid);

  await device.AVTransportService.BecomeCoordinatorOfStandaloneGroup({ InstanceID: 0 });
}

async function getDeviceByUuid(uuid: string): Promise<SonosDevice> {
  const manager = await getManager();
  const device = getDiscoveredDevices(manager).find((item) => item.Uuid === uuid);

  if (device === undefined) {
    throw new Error("Speaker not found");
  }

  return device;
}

export async function getLatestState(): Promise<SonosState | null> {
  const storedState = await storage.getState();

  if (storedState !== null) {
    return storedState.sonosState;
  }

  const coordinator = await getActiveCoordinator();

  if (coordinator === undefined) {
    await showToast({
      title: "No explicit group set",
      style: Toast.Style.Failure,
    });

    return null;
  }

  const state = await storage.setState(coordinator);

  return state.sonosState;
}

export async function isPlaying() {
  const state = await getLatestState();
  return state?.transportState === "PLAYING";
}

export async function getAvailableGroups(): Promise<string[]> {
  const zones = await getZoneGroups();
  const groups = new Set(zones.map((zone) => zone.name));

  return Array.from(groups);
}

export async function getActiveCoordinator(): Promise<SonosDevice | undefined> {
  const group = await storage.getActiveGroup();
  const coordinator = await getGroupCoordinator(group);

  return coordinator;
}

export async function getGroupCoordinator(group: string | undefined): Promise<SonosDevice | undefined> {
  let coordinator = await getCoordinatorByGroup(group);

  if (coordinator === undefined) {
    await storage.setActiveGroup(undefined);
    coordinator = await getCoordinatorByGroup(await getDefaultGroup());
  }

  if (coordinator === undefined) {
    throw Error("No coordinator found");
  }

  return coordinator;
}

async function getDefaultGroup() {
  const groups = await getAvailableGroups();
  return groups.length > 1 ? undefined : groups[0];
}

async function getCoordinatorByGroup(group: string | undefined): Promise<SonosDevice | undefined> {
  if (!group) return undefined;

  const zones = await getZoneGroups();
  const zone = zones.find((item) => item.name === group);

  if (zone === undefined) {
    return undefined;
  }

  const manager = await getManager();
  const devices = getDiscoveredDevices(manager);

  return devices.find((device) => device.Uuid === zone.coordinator.uuid);
}
