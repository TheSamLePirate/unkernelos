/**
 * Shell steps that never replace a file unless asked to. $1, $2: the paths.
 * Exit code TAKEN: the name is already used, and nothing was touched.
 */
export const TAKEN = 17;
const FREE = (path: string) => `if [ -e "${path}" ] || [ -L "${path}" ]; then exit ${TAKEN}; fi`;

export const CREATE = `${FREE("$1")}
set -C
: > "$1"`;
/** `mv` and `cp` would put the source inside a folder that has the target's name. */
export const MOVE = `${FREE("$2")}
mv -- "$1" "$2"`;
export const COPY = `${FREE("$2")}
cp -a -- "$1" "$2"`;
export const MOVE_OVER = `[ -d "$2" ] && exit ${TAKEN}
mv -f -- "$1" "$2"`;
export const COPY_OVER = `[ -d "$2" ] && exit ${TAKEN}
cp -af -- "$1" "$2"`;
