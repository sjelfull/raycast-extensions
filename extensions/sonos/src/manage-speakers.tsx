import { Action, ActionPanel, Detail, Icon, List, showToast, Toast, useNavigation } from "@raycast/api";
import { useSpeakers } from "./core/hooks";
import { joinSpeakerToGroup, Speaker, ungroupSpeaker } from "./core/sonos";
import { NoSystemContent } from "./core/utils";

export default function ManageSpeakersCommand() {
  const { speakers, systemDetected, reload } = useSpeakers();

  if (!systemDetected) {
    return <Detail isLoading={false} markdown={NoSystemContent} />;
  }

  return (
    <List isLoading={speakers === undefined} navigationTitle="Speakers">
      {(speakers ?? []).map((speaker) => (
        <SpeakerListItem key={speaker.uuid} speaker={speaker} speakers={speakers ?? []} onChange={reload} />
      ))}
    </List>
  );
}

function SpeakerListItem({
  speaker,
  speakers,
  onChange,
}: {
  speaker: Speaker;
  speakers: Speaker[];
  onChange: () => Promise<void>;
}) {
  const standalone = isStandalone(speaker, speakers);
  const joinTargets = speakers.filter((item) => item.uuid !== speaker.uuid && item.groupName !== speaker.groupName);

  return (
    <List.Item
      title={speaker.name}
      subtitle={standalone ? "Standalone" : speaker.groupName}
      icon={Icon.SpeakerOn}
      accessories={speaker.isCoordinator && !standalone ? [{ text: "Coordinator" }] : []}
      actions={
        <ActionPanel>
          {joinTargets.length > 0 ? (
            <Action.Push
              title="Join Another Speaker"
              icon={Icon.Link}
              target={<JoinSpeakerList speaker={speaker} targets={joinTargets} onJoined={onChange} />}
            />
          ) : null}
          {!standalone ? (
            <Action
              title="Make Standalone"
              icon={Icon.Minus}
              onAction={async () => {
                try {
                  await ungroupSpeaker(speaker.uuid);
                  await showToast({
                    title: `"${speaker.name}" is now standalone`,
                  });
                  await onChange();
                } catch (error) {
                  await showToast({
                    title: "Failed to ungroup speaker",
                    style: Toast.Style.Failure,
                  });
                }
              }}
            />
          ) : null}
        </ActionPanel>
      }
    />
  );
}

function JoinSpeakerList({
  speaker,
  targets,
  onJoined,
}: {
  speaker: Speaker;
  targets: Speaker[];
  onJoined: () => Promise<void>;
}) {
  const { pop } = useNavigation();

  return (
    <List navigationTitle={`Join ${speaker.name} with`}>
      {targets.map((target) => (
        <List.Item
          key={target.uuid}
          title={target.name}
          subtitle={target.groupName}
          icon={Icon.SpeakerOn}
          actions={
            <ActionPanel>
              <Action
                title="Join"
                onAction={async () => {
                  try {
                    await joinSpeakerToGroup(speaker.uuid, target.name);
                    await showToast({
                      title: `Joined "${speaker.name}" with "${target.name}"`,
                    });
                    await onJoined();
                    pop();
                  } catch (error) {
                    await showToast({
                      title: "Failed to join speakers",
                      style: Toast.Style.Failure,
                    });
                  }
                }}
              />
            </ActionPanel>
          }
        />
      ))}
    </List>
  );
}

function isStandalone(speaker: Speaker, speakers: Speaker[]): boolean {
  return speakers.filter((item) => item.groupName === speaker.groupName).length === 1;
}
