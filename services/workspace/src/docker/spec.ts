import type { WorkspaceLimits } from "../config.js";
import { EGRESS_PORT } from "../egress/policy.js";
import {
  captureHelperLabels,
  LEARNER_GID,
  LEARNER_HOME,
  LEARNER_UID,
  OBSERVER_UID,
  SPEC_LABEL,
  WORK_DIR,
  WORKSPACE_MOUNT,
  type WorkspaceKey,
  type WorkspaceNames,
  workspaceLabels,
} from "../identity.js";
import { SPEC_REVISION, specDigest } from "./spec-digest.js";

// The create body of a workspace container (design 4.5). Every key is on an exact allowlist that U-spec pins
// with its value: adding a key, here or in a later change, is a reviewed change of that guard.
// A change of any value outside `Image` and `Labels` reaches existing workspaces through the spec label at their next start; a new image through its Id (ADR-0002 item 5 as amended by #92).

/** What the builder needs, from the types of config and identity only. */
export interface ContainerSpecInput {
  image: string;
  /** The labels carry it; the names alone do not expose it as a field. */
  instance: string;
  key: WorkspaceKey;
  names: WorkspaceNames;
  limits: WorkspaceLimits;
}

/** If the VM itself runs out of memory, the kernel picks a workspace before Postgres; raising needs no privilege. */
const OOM_SCORE_ADJ = 500;
/**
 * Scratch space beside a read-only rootfs. `exec` because `$HOME` on the volume is executable anyway, so
 * `noexec` would add no boundary and would break tools that run build steps from `/tmp`.
 */
const TMP_MOUNT_OPTIONS = "rw,nosuid,nodev,exec,size=256m,mode=1777";
/**
 * The tmpfs mount point, also the directory of the terminal pid files (#110): the only writable path beside the
 * read-only rootfs that is wiped at container stop, so a stale pid file never names a process of a later start.
 */
const SCRATCH_DIR = "/tmp";
/** Seconds between SIGTERM and SIGKILL on a stop, the container's and the service's: lets an agent flush its transcript. */
export const STOP_TIMEOUT_SECONDS = 10;
/** Keeps the container alive; every process comes from exec (#32). */
const KEEPER_COMMAND = ["sleep", "infinity"];
/** The compose service name of the egress proxy, which compose makes a DNS alias on the workspace network. */
const EGRESS_PROXY_URL = `http://egress:${EGRESS_PORT}`;
/**
 * Constants only, so no secret enters the digest label. A convenience, not the control: the network has no other
 * way out (ADR-0002 items 5 and 6 as amended by #293). No HTTP_PROXY: the proxy refuses plain HTTP, and loopback
 * dev servers under any name stay off the proxy path.
 */
const WORKSPACE_ENV: readonly string[] = [
  `HOME=${LEARNER_HOME}`,
  `HTTPS_PROXY=${EGRESS_PROXY_URL}`,
  "NO_PROXY=localhost,127.0.0.1,::1",
  // Every host it turns off is outside the egress allowlist, so that traffic could only be denied.
  "CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1",
];

export interface ContainerCreateBody {
  Image: string;
  User: string;
  Env: string[];
  WorkingDir: string;
  Cmd: string[];
  Labels: Record<string, string>;
  StopTimeout: number;
  HostConfig: {
    NanoCpus: number;
    Memory: number;
    /** Equal to `Memory`: a limit hit is an immediate OOM kill, not a crawl through swap. */
    MemorySwap: number;
    PidsLimit: number;
    OomScoreAdj: number;
    Tmpfs: Record<string, string>;
    CapDrop: string[];
    SecurityOpt: string[];
    ReadonlyRootfs: boolean;
    Init: boolean;
    RestartPolicy: { Name: "no" };
    NetworkMode: string;
    Mounts: Array<{
      Type: "volume";
      Source: string;
      Target: string;
      VolumeOptions: { NoCopy: boolean };
    }>;
  };
}

/** The create body without `Image` and `Labels`, the part the spec label hashes. */
function hardenedBody(input: ContainerSpecInput): Omit<ContainerCreateBody, "Image" | "Labels"> {
  return {
    // Numeric, so no passwd entry in the image is needed or trusted.
    User: `${LEARNER_UID}:${LEARNER_GID}`,
    // Constants only: no value from the service's config enters this `Env`; of the bodies sent to Docker, only the
    // `Env` of a terminal shell's exec and of a mentor exec carries the agent key (ADR-0002 item 14).
    Env: [...WORKSPACE_ENV],
    WorkingDir: WORK_DIR,
    Cmd: [...KEEPER_COMMAND],
    StopTimeout: STOP_TIMEOUT_SECONDS,
    HostConfig: {
      NanoCpus: input.limits.nanoCpus,
      Memory: input.limits.memoryBytes,
      MemorySwap: input.limits.memoryBytes,
      PidsLimit: input.limits.pidsLimit,
      OomScoreAdj: OOM_SCORE_ADJ,
      Tmpfs: { [SCRATCH_DIR]: TMP_MOUNT_OPTIONS },
      // git, node, python and an agent CLI need no capability.
      CapDrop: ["ALL"],
      SecurityOpt: ["no-new-privileges:true"],
      // All state lives in the volume, so nothing hides in the container layer.
      ReadonlyRootfs: true,
      // docker-init forwards SIGTERM to the keeper and reaps zombies.
      Init: true,
      // Only the service starts workspaces.
      RestartPolicy: { Name: "no" },
      NetworkMode: input.names.network,
      // Content comes only from the starter tar: `NoCopy` keeps the image's files out of the volume.
      Mounts: [
        {
          Type: "volume",
          Source: input.names.volume,
          Target: WORKSPACE_MOUNT,
          VolumeOptions: { NoCopy: true },
        },
      ],
    },
  };
}

export function containerSpecDigest(input: ContainerSpecInput): string {
  return specDigest(SPEC_REVISION, hardenedBody(input));
}

export function buildContainerSpec(input: ContainerSpecInput): ContainerCreateBody {
  return {
    Image: input.image,
    ...hardenedBody(input),
    Labels: {
      ...workspaceLabels(input.instance, input.key, "container"),
      [SPEC_LABEL]: containerSpecDigest(input),
    },
  };
}

// The capture helper (ADR-0013 item 10): a container that is never started, from which a capture reads the
// workspace volume's session tree, so the read holds the helper's lock in Docker, not the workspace container's.
// Another exact allowlist, pinned whole by U-helper-spec.

/** An empty entrypoint, so the image's own one never runs, also if something starts the helper. */
const HELPER_ENTRYPOINT: readonly string[] = [];
/** A started helper exits at once. */
const HELPER_COMMAND = ["true"];

export interface CaptureHelperCreateBody {
  Image: string;
  Entrypoint: string[];
  Cmd: string[];
  User: string;
  Env: string[];
  NetworkDisabled: boolean;
  Labels: Record<string, string>;
  HostConfig: {
    NanoCpus: number;
    Memory: number;
    MemorySwap: number;
    PidsLimit: number;
    OomScoreAdj: number;
    CapDrop: string[];
    SecurityOpt: string[];
    ReadonlyRootfs: boolean;
    RestartPolicy: { Name: "no" };
    NetworkMode: string;
    Mounts: Array<{
      Type: "volume";
      Source: string;
      Target: string;
      ReadOnly: boolean;
      VolumeOptions: { NoCopy: boolean; Labels: Record<string, string> };
    }>;
  };
}

/**
 * `input.image` is the image Id of the inspected workspace container. The workspace's own limits apply should
 * anything start the helper; with a read-only root and a read-only mount it can then write nowhere.
 */
export function buildCaptureHelperSpec(input: ContainerSpecInput): CaptureHelperCreateBody {
  return {
    Image: input.image,
    Entrypoint: [...HELPER_ENTRYPOINT],
    Cmd: [...HELPER_COMMAND],
    User: `${LEARNER_UID}:${LEARNER_GID}`,
    // No value of the service: the image's own `ENV` is all a helper has.
    Env: [],
    NetworkDisabled: true,
    Labels: captureHelperLabels(input.instance, input.key),
    HostConfig: {
      NanoCpus: input.limits.nanoCpus,
      Memory: input.limits.memoryBytes,
      MemorySwap: input.limits.memoryBytes,
      PidsLimit: input.limits.pidsLimit,
      OomScoreAdj: OOM_SCORE_ADJ,
      CapDrop: ["ALL"],
      SecurityOpt: ["no-new-privileges:true"],
      ReadonlyRootfs: true,
      RestartPolicy: { Name: "no" },
      NetworkMode: "none",
      Mounts: [
        {
          Type: "volume",
          Source: input.names.volume,
          Target: WORKSPACE_MOUNT,
          ReadOnly: true,
          // The labels reach Docker only when the volume is missing at the create, which then makes it with them.
          VolumeOptions: {
            NoCopy: true,
            Labels: workspaceLabels(input.instance, input.key, "volume"),
          },
        },
      ],
    },
  };
}

// The exec of a terminal shell (design 3.2, ADR-0002 item 13): exact allowlists like the container create
// body, pinned by U-exec-body. No `Privileged`, no `DetachKeys`: the shell gets no privilege the container lacks.
// The kill exec (#110) is a second exact allowlist: no TTY, nothing attached. The sweep exec (#125) is a third, with
// the kill exec's settings.

/** The size Docker gives the TTY until the browser's first `resize` corrects it (rows, columns). */
const EXEC_CONSOLE_SIZE: [number, number] = [24, 80];
/**
 * Runs the wrapper and the kill script, not `TERMINAL_SHELL`: that may be any shell (zsh, fish) while both scripts
 * are POSIX sh, and every supported image has `/bin/sh` (Ubuntu dash, Alpine busybox ash).
 */
const EXEC_SHELL = "/bin/sh";
/**
 * The variable the agent CLI reads its API key from (smoke row K1 proves it). One constant beside `agentKeyEnv`, so
 * both consumers of the key (ADR-0002 item 14), the terminal shell and the mentor, use the same rule.
 */
const AGENT_API_KEY_VARIABLE = "ANTHROPIC_API_KEY";

/** The exec `Env` entries that hand the agent CLI its key: none when the service has no key. */
export function agentKeyEnv(agentApiKey: string | null): string[] {
  return agentApiKey === null ? [] : [`${AGENT_API_KEY_VARIABLE}=${agentApiKey}`];
}

/** HUP to KILL, in the container, so the service never waits for it (Stepan, #110 decision 3). */
const KILL_GRACE_SECONDS = 2;
/**
 * Rounds of `sleep 1` the kill script waits for the shell's pid file: a kill can start before the wrapper wrote it,
 * when the terminal ends right after it opened (#542), e.g. a shell that arrives after `closeAll`. That window is
 * normally milliseconds but has not been timed under CPU load, so 5 s is a generous cap. It costs the service
 * nothing, since the service never waits for the kill exec; it only bounds how long one `sh` and one `sleep` linger
 * in the container when the file never appears (full `/tmp`, removed by the learner). With the grace it also stays
 * under the 10 s in which #110 wants every process of an ended session gone. Integer rounds, not a clock: ADR-0002
 * item 13 promises only `sleep`, whose POSIX operands are integers, and a round count still ends when the pids limit
 * makes every `sleep` fork fail at once, where a `date` deadline would spin.
 */
const KILL_PID_FILE_WAIT_ROUNDS = 5;
/** The kill script's `$0`: what `ps` and sh's error messages show for it. */
const KILL_SCRIPT_NAME = "terminal-kill";

/**
 * Records the shell's pid, then becomes `TERMINAL_SHELL -l` ($0) in the same process. runc makes every exec a session
 * leader, so that pid is also the session id the kill script signals; no `setsid`, which in a session leader forks and
 * exits 0, ending the terminal at once. `;`, not `&&`: a full `/tmp` must not keep the terminal from opening, and sh's
 * "cannot create" line is then the learner's only hint, so stderr stays visible. $1 is the per-shell tag.
 */
const SHELL_WRAPPER = `echo $$ > "${SCRATCH_DIR}/.terminal-$1.pid"; exec "$0" -l`;

/**
 * Ends every process of the session the pid file of tag $1 names: HUP, the grace, then KILL for HUP-immune and stopped
 * processes, and the file goes last, so it exists only while a kill is still owed. The file is learner-writable: `[`
 * fails on anything that is not an integer, and `-gt 1` refuses session 1 (docker-init and the keeper, whose signal
 * stops the container). A session, not a process group, because job-control shells put each job in its own group.
 * The file may not exist yet when the kill starts (an end right after the open, #542), hence the bounded wait for a
 * non-empty file; `-f` keeps `read` off a FIFO or device, which would block it forever.
 */
const KILL_SCRIPT = `f="${SCRATCH_DIR}/.terminal-$1.pid"
i=0
while [ ! -s "$f" ] && [ "$i" -lt ${KILL_PID_FILE_WAIT_ROUNDS} ]; do sleep 1; i=$((i + 1)); done
[ -f "$f" ] || exit 3
read -r sid < "$f"
[ "$sid" -gt 1 ] || exit 3
pkill -HUP -s "$sid"
sleep ${KILL_GRACE_SECONDS}
pkill -KILL -s "$sid"
rm -f "$f"`;

/**
 * Pid files the startup sweep handles per container start (#125). One container run leaves at most one owed file per
 * service crash with a session open, plus kills that could not start, because `/tmp` is wiped at stop and idle stop
 * ends a run after `ENVIRONMENT_IDLE_STOP_MINUTES` (30 by default); 32 is far above that and bounds the script to 64 `pkill` runs and 32 `rm`
 * arguments. Files past it wait for the next start or the container stop.
 */
const SWEEP_MAX_FILES = 32;
/**
 * HUP to KILL in the sweep, with the kill exec's value and reason. Its own constant because, unlike the kill exec,
 * the service waits for the sweep's end, so `KILL_GRACE_SECONDS`'s comment would not hold for it.
 */
const SWEEP_GRACE_SECONDS = 2;
/** The sweep script's `$0`: what `ps` and sh's error messages show for it. */
const SWEEP_SCRIPT_NAME = "terminal-sweep";
/**
 * The sweep's report, its only output channel: a detached exec has no stdout to read. 10 and 11 avoid sh's own 1
 * and 2, Docker's 126-128 and the signal exits from 129 up; 0 means no file other than the live ones was found.
 */
export const SWEEP_EXIT_SWEPT = 10;
export const SWEEP_EXIT_CAPPED = 11;

/**
 * Ends the sessions of every pid file no live shell owns ($1..$n are the live tags, which hold no space, so a padded
 * substring match is a membership test). The positional parameters are then reused as the list of files to remove,
 * which stays safe for the learner-chosen names under `/tmp` where a space-joined variable would not. An unmatched
 * glob yields the pattern itself, hence `-e`. Every file looked at goes, valid or not; `-f` keeps `read` off a FIFO,
 * which would block it, and the content check is the kill script's, refusing session 1. HUP every owed session, wait
 * once and only when a HUP was sent, so a start with nothing owed holds the workspace lock for one poll, then KILL.
 * No `set -e`: a `pkill` that matches nothing must not stop the rest. Every name starts with `/tmp/`, so `rm` reads
 * none as an option.
 */
const SWEEP_SCRIPT = `live=" $* "
set --
n=0; sids=; capped=
for f in ${SCRATCH_DIR}/.terminal-*.pid; do
  [ -e "$f" ] || continue
  t=\${f#${SCRATCH_DIR}/.terminal-}; t=\${t%.pid}
  case "$live" in *" $t "*) continue ;; esac
  [ "$n" -lt ${SWEEP_MAX_FILES} ] || { capped=1; break; }
  n=$((n + 1)); set -- "$@" "$f"
  [ -f "$f" ] || continue
  sid=; read -r sid < "$f"
  [ "$sid" -gt 1 ] 2>/dev/null || continue
  pkill -HUP -s "$sid"; sids="$sids $sid"
done
[ -z "$sids" ] || sleep ${SWEEP_GRACE_SECONDS}
for sid in $sids; do pkill -KILL -s "$sid"; done
[ "$#" -eq 0 ] || rm -f "$@"
[ -z "$capped" ] || exit ${SWEEP_EXIT_CAPPED}
[ "$n" -eq 0 ] || exit ${SWEEP_EXIT_SWEPT}
exit 0`;

export interface ExecCreateBody {
  AttachStdin: true;
  AttachStdout: true;
  AttachStderr: true;
  Tty: true;
  /** The wrapper, then its $0 (the shell) and $1 (the tag). */
  Cmd: [typeof EXEC_SHELL, "-c", string, string, string];
  Env: string[];
  User: string;
  WorkingDir: string;
  ConsoleSize: [number, number];
}

export interface ExecStartBody {
  Detach: false;
  Tty: true;
}

export interface KillExecCreateBody {
  AttachStdin: false;
  AttachStdout: false;
  AttachStderr: false;
  Tty: false;
  /** The kill script, then its $0 and $1 (the tag). */
  Cmd: [typeof EXEC_SHELL, "-c", string, typeof KILL_SCRIPT_NAME, string];
  User: string;
  WorkingDir: "/";
}

export interface SweepExecCreateBody {
  AttachStdin: false;
  AttachStdout: false;
  AttachStderr: false;
  Tty: false;
  /** The sweep script, then its $0 and the live tags ($1..$n). */
  Cmd: [typeof EXEC_SHELL, "-c", string, typeof SWEEP_SCRIPT_NAME, ...string[]];
  User: string;
  WorkingDir: "/";
}

/** `Tty` must match the kill, sweep, cleanup and observer exec create bodies. */
export interface DetachedExecStartBody {
  Detach: true;
  Tty: false;
}

/**
 * `shell` is `TERMINAL_SHELL`, already checked as an absolute path by the config; `tag` names the pid file;
 * `agentApiKey` is the config's key, which only `Env` carries, never `Cmd`, because exec inspect shows the arguments.
 */
export function execCreateBody(
  shell: string,
  tag: string,
  agentApiKey: string | null,
): ExecCreateBody {
  return {
    AttachStdin: true,
    AttachStdout: true,
    AttachStderr: true,
    Tty: true,
    // Positional arguments, so neither the shell path nor the tag ever becomes shell syntax.
    Cmd: [EXEC_SHELL, "-c", SHELL_WRAPPER, shell, tag],
    // Added to the container's own `HOME`. The agent key, when configured, is the only `Env` entry taken from the
    // service's config (ADR-0002 item 14); `TERMINAL_SHELL` goes into `Cmd`, not here.
    Env: ["TERM=xterm-256color", "LANG=C.UTF-8", ...agentKeyEnv(agentApiKey)],
    User: `${LEARNER_UID}:${LEARNER_GID}`,
    WorkingDir: WORK_DIR,
    ConsoleSize: [...EXEC_CONSOLE_SIZE],
  };
}

export function execStartBody(): ExecStartBody {
  return { Detach: false, Tty: true };
}

/**
 * The same user as the shell, so it can signal the shell's processes. No `Env`: the container's `HOME` and the image's
 * `PATH` are all the script needs. `WorkingDir /` because the learner may have deleted the shell's working directory,
 * and an exec whose cwd is missing does not start. The tag is not checked: the adapter that generated it is its only
 * producer.
 */
export function killExecCreateBody(tag: string): KillExecCreateBody {
  return {
    AttachStdin: false,
    AttachStdout: false,
    AttachStderr: false,
    Tty: false,
    Cmd: [EXEC_SHELL, "-c", KILL_SCRIPT, KILL_SCRIPT_NAME, tag],
    User: `${LEARNER_UID}:${LEARNER_GID}`,
    WorkingDir: "/",
  };
}

/**
 * The kill exec's settings, for the same reasons. The tags are not checked, as in `killExecCreateBody`: the adapter
 * is their only producer, and in the script they only ever sit inside a quoted `case` subject.
 */
export function shellSweepExecCreateBody(liveTags: readonly string[]): SweepExecCreateBody {
  return {
    AttachStdin: false,
    AttachStdout: false,
    AttachStderr: false,
    Tty: false,
    Cmd: [EXEC_SHELL, "-c", SWEEP_SCRIPT, SWEEP_SCRIPT_NAME, ...liveTags],
    User: `${LEARNER_UID}:${LEARNER_GID}`,
    WorkingDir: "/",
  };
}

export function detachedExecStartBody(): DetachedExecStartBody {
  return { Detach: true, Tty: false };
}

// The exec of one command check: a fourth exact allowlist, pinned by U-exec-check. It runs as the slot uid with
// stdin attached for the checks tar and no TTY, so Docker frames stdout and stderr and the marker can be told
// apart from the learner's output.

/** The check script's `$0`: what `ps` and sh's error messages show for it. */
const CHECK_SCRIPT_NAME = "academy-check";

/**
 * The setup of a check, run as the slot uid: `$1` is the uid, `$2` the lesson's `run` text, both positional so
 * neither becomes script text. It kills and removes what an earlier run of the slot left, checks the work dir
 * while the slot dir is still empty (the only name the learner chooses that the slot uid resolves), makes a new
 * HOME, TMPDIR and checks dir without `-p`, unpacks the checks tar from stdin and prints the marker last. Exit
 * codes 119-125 are setup failures, always before the marker. The `printf` line holds a backslash and an `n`.
 */
export const CHECK_SCRIPT = `u="$1"
s="/workspace/.academy-grader/$u"
d="$s/checks"
kill -9 -1 2>/dev/null
rm -rf "$s"/* "$s"/.[!.]* "$s"/..?* 2>/dev/null
n=$(ls -A "$s") && [ -z "$n" ] || exit 119
cd -P /workspace/home/work && [ "$PWD" = /workspace/home/work ] || exit 123
chmod 700 "$s" || exit 120
mkdir -m 700 "$s/home" || exit 124
mkdir -m 700 "$s/tmp" || exit 125
mkdir -m 700 "$d" || exit 121
tar -x -C "$d" || exit 122
exec 0</dev/null
export ACADEMY_CHECKS_DIR="$d" ACADEMY_GRADER_SCRATCH="$s" HOME="$s/home" TMPDIR="$s/tmp"
printf 'academy-check-started\\n'
exec /bin/sh -c "$2"`;

export interface CheckExecCreateBody {
  AttachStdin: true;
  AttachStdout: true;
  AttachStderr: true;
  Tty: false;
  /** The setup script, then its $0, the uid ($1) and the run text ($2). */
  Cmd: [typeof EXEC_SHELL, "-c", string, typeof CHECK_SCRIPT_NAME, string, string];
  User: string;
  WorkingDir: "/";
}

/** `Tty` must match the check exec's create body. */
export interface CheckExecStartBody {
  Detach: false;
  Tty: false;
}

/**
 * No `Env` and no key parameter: a check runs learner code, and an agent key in its environment would reach
 * every process the grader starts. The script exports the four variables a grader reads, HOME among them.
 * `WorkingDir /` so a missing or replaced work dir fails inside the script with its own code, not in Docker.
 */
export function checkExecCreateBody(uid: number, run: string): CheckExecCreateBody {
  return {
    AttachStdin: true,
    AttachStdout: true,
    AttachStderr: true,
    Tty: false,
    Cmd: [EXEC_SHELL, "-c", CHECK_SCRIPT, CHECK_SCRIPT_NAME, String(uid), run],
    User: `${uid}:${uid}`,
    WorkingDir: "/",
  };
}

export function checkExecStartBody(): CheckExecStartBody {
  return { Detach: false, Tty: false };
}

// The exec of a rubric check (#37) and of a hidden-task run's agent (#39): a seventh exact allowlist, pinned by
// U-exec-check. The check body plus `Env`, started with the check's start body; the runtime picks it only for a target
// that asks for the agent key.

export interface MentorExecCreateBody extends CheckExecCreateBody {
  /** Exactly the agent key, or nothing when the service has none. */
  Env: string[];
}

/**
 * The check body with the agent key in `Env`: the mentor runs the agent CLI and no learner code (its tools only read),
 * so the key goes to that CLI on its own exec (ADR-0002 item 14 as amended by #37). A hidden-task run's agent exec uses
 * the same body and does run learner code: the copy's hooks and MCP servers and every command the agent runs hold the
 * key (ADR-0002 item 14 as amended by #39). Never in `Cmd`, which exec inspect shows. As the slot uid, so the learner's
 * uid 1000 cannot read this exec's environment.
 */
export function mentorExecCreateBody(
  uid: number,
  run: string,
  agentApiKey: string | null,
): MentorExecCreateBody {
  return { ...checkExecCreateBody(uid, run), Env: agentKeyEnv(agentApiKey) };
}

// The cleanup exec of a check: a fifth exact allowlist, pinned by U-exec-check. Nothing attached and no TTY; it is
// started detached and its exit code is the whole report.

/** The cleanup script's `$0`: what `ps` and sh's error messages show for it. */
const CHECK_CLEANUP_SCRIPT_NAME = "academy-cleanup";

/**
 * The cleanup of a check's slot, run as the slot uid with `$1` the uid. `kill -9 -1` as that uid in up to five rounds,
 * each followed by a scan of `/proc` made of builtins only, so the scan forks nothing and skips the script itself;
 * zombies are not counted. Then it empties the slot dir and reports by exit code: 0 none left (not `clean` by itself:
 * the observer then runs, check-process.ts), 4 processes left, 5 files left, 7 both, 6 when it cannot read its own
 * `/proc` entry, so a count of 0 would mean nothing.
 */
export const CHECK_CLEANUP_SCRIPT = `u="$1"
s="/workspace/.academy-grader/$u"
for r in 1 2 3 4 5; do
  kill -9 -1 2>/dev/null
  n=0
  for f in /proc/[0-9]*/status; do
    k= z=; [ "$f" = "/proc/$$/status" ] && continue
    while read -r k v w; do
      case "$k" in State:) z="$v" ;; Uid:) break ;; esac
    done 2>/dev/null < "$f"
    [ "$k" = Uid: ] && [ "$v" = "$u" ] && [ "$z" != Z ] && n=$((n + 1))
  done
  [ "$n" -eq 0 ] || [ "$r" = 5 ] && break
  sleep 1
done
rm -rf "$s"/* "$s"/.[!.]* "$s"/..?* 2>/dev/null
m=$(ls -A "$s") && [ -z "$m" ] && q=0 || q=1
[ -r "/proc/$$/status" ] || exit 6
case "$n:$q" in 0:0) exit 0 ;; 0:1) exit 5 ;; *:0) exit 4 ;; *) exit 7 ;; esac`;

export interface CheckCleanupExecCreateBody {
  AttachStdin: false;
  AttachStdout: false;
  AttachStderr: false;
  Tty: false;
  /** The cleanup script, then its $0 and the uid ($1). */
  Cmd: [typeof EXEC_SHELL, "-c", string, typeof CHECK_CLEANUP_SCRIPT_NAME, string];
  User: string;
  WorkingDir: "/";
}

/**
 * No `Env` and no key parameter, as for the check itself: the container's `HOME` and the image's `PATH` are all the
 * script needs. `WorkingDir /` because the learner may have removed or replaced the work dir.
 */
export function checkCleanupExecCreateBody(uid: number): CheckCleanupExecCreateBody {
  return {
    AttachStdin: false,
    AttachStdout: false,
    AttachStderr: false,
    Tty: false,
    Cmd: [EXEC_SHELL, "-c", CHECK_CLEANUP_SCRIPT, CHECK_CLEANUP_SCRIPT_NAME, String(uid)],
    User: `${uid}:${uid}`,
    WorkingDir: "/",
  };
}

// The observer exec of a check's slot: a sixth exact allowlist, pinned by U-exec-check. It runs as OBSERVER_UID,
// nothing attached and no TTY, started detached; its exit code is the whole report.

/** The observer script's `$0`: what `ps` and sh's error messages show for it. */
const SLOT_OBSERVE_SCRIPT_NAME = "academy-observe";

/**
 * Counts the processes of the slot uid `$1` from outside that uid. It first exits 6 unless `kernel.pid_max` is at least
 * 4194304 (read with `/bin/cat`: the shell's `read` takes one byte per call, and a sysctl file answers only the first),
 * it can read pid 1's status (no `hidepid`) and the last allocated pid moves across its own subshell (a live counter).
 * A window counts only when the last allocated pid is the same before and after it and `/proc/uptime` moved by at most
 * 20 hundredths: at that `pid_max`, and while the conditions of ADR-0002 item 12 "Image" hold, the counter cannot come
 * round to the same value within the container's CPU limit in that time (ADR-0002 item 12 "Image", conditions (v) to
 * (vii), as amended by #284). It scans twice when the first scan counts none: a pid is allocated before its process is
 * listed, so one scan can miss a child whose parent ended before it was read, and the second scan lists that child.
 * Between the two pid reads only builtins run; `1$b - 100` keeps a hundredths value like 08 from being read as octal. A
 * zombie counts only with more than one thread, because its other threads still run. Exit 0 at the first such window
 * that counts none; otherwise up to five rounds of up to 20 windows, one second apart, then 4 when a settled window
 * counted a process and 8 when none settled; 6 when `/proc` cannot be read.
 */
export const SLOT_OBSERVE_SCRIPT = `u="$1"
g=$(/bin/cat /proc/sys/kernel/pid_max) || exit 6
[ "$g" -ge 4194304 ] || exit 6
read -r x x x x p < /proc/loadavg || exit 6
( : )
read -r x x x x q < /proc/loadavg || exit 6
[ "$p" != "$q" ] || exit 6
read -r k v 2>/dev/null < /proc/1/status || exit 6
c=
for r in 1 2 3 4 5; do
  t=0
  while [ "$t" -lt 20 ]; do
    t=$((t + 1))
    IFS='. ' read -r a b x < /proc/uptime || exit 6
    d=$((a * 100 + 1$b - 100))
    read -r x x x x p < /proc/loadavg || exit 6
    n=0
    for s in 1 2; do
      for f in /proc/[0-9]*/status; do
        m= z=
        {
          while read -r k v w; do
            case "$k" in State:) z="$v" ;; Uid:) [ "$v" = "$u" ] && m=1; break ;; esac
          done
          if [ -n "$m" ] && [ "$z" = Z ]; then
            while read -r k v w; do [ "$k" = Threads: ] && break; done
            [ "$k" = Threads: ] && [ "$v" -gt 1 ] || m=
          fi
        } 2>/dev/null < "$f"
        [ -n "$m" ] && n=$((n + 1))
      done
      [ "$n" -eq 0 ] || break
    done
    read -r x x x x q < /proc/loadavg || exit 6
    IFS='. ' read -r a b x < /proc/uptime || exit 6
    [ "$p" = "$q" ] || continue
    [ $((a * 100 + 1$b - 100 - d)) -le 20 ] || continue
    [ "$n" -eq 0 ] && exit 0
    c=$n
    break
  done
  [ "$r" = 5 ] || /bin/sleep 1
done
[ -n "$c" ] && exit 4
exit 8`;

/**
 * The observer's only variable: a `PATH` of root-owned image directories, so no command it might look up resolves to
 * a file the learner or a check could plant. The script itself names `/bin/cat` and `/bin/sleep`.
 */
export const SLOT_OBSERVE_ENV: readonly string[] = ["PATH=/usr/bin:/bin"];

export interface SlotObserveExecCreateBody {
  AttachStdin: false;
  AttachStdout: false;
  AttachStderr: false;
  Tty: false;
  /** The observer script, then its $0 and the slot uid ($1). */
  Cmd: [typeof EXEC_SHELL, "-c", string, typeof SLOT_OBSERVE_SCRIPT_NAME, string];
  User: string;
  WorkingDir: "/";
  Env: string[];
}

/** `WorkingDir /` because the learner may have removed or replaced the work dir. */
export function slotObserveExecCreateBody(uid: number): SlotObserveExecCreateBody {
  return {
    AttachStdin: false,
    AttachStdout: false,
    AttachStderr: false,
    Tty: false,
    Cmd: [EXEC_SHELL, "-c", SLOT_OBSERVE_SCRIPT, SLOT_OBSERVE_SCRIPT_NAME, String(uid)],
    User: `${OBSERVER_UID}:${OBSERVER_UID}`,
    WorkingDir: "/",
    Env: [...SLOT_OBSERVE_ENV],
  };
}
