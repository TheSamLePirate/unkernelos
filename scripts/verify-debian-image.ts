import { createKernel } from "unkernel/node";

const imgPath = process.argv[2];
if (!imgPath) {
  console.error("Usage: node scripts/verify-debian-image.ts <path/to/debian.erofs>");
  process.exit(1);
}

console.log(`[verify] Booting ${imgPath} inside unkernel.wasm...`);
const vm = await createKernel({
  distro: imgPath,
  memoryMiB: 1024,
  jit: true,
});

try {
  const res = await vm.exec("/bin/sh", [
    "-c",
    [
      'export PATH="/usr/local/bin:/usr/bin:/bin:$PATH"',
      'echo "KERNEL=$(uname -a)"',
      'echo "GIT=$(git --version)"',
      'echo "GH=$(gh --version | head -n1)"',
      'echo "PYTHON=$(python3 --version)"',
      'echo "PIP=$(pip3 --version)"',
      'echo "SCIENCE=$(python3 -c \'import numpy, matplotlib; print(numpy.__version__, matplotlib.__version__)\')"',
      'echo "SQLITE=$(sqlite3 --version)"',
      'echo "RUST=$(rustc --version)"',
      'echo "CARGO=$(cargo --version)"',
      'echo "OCAML=$(ocaml -version)"',
      'echo "DUNE=$(dune --version)"',
      'echo "MICROML=$(cat /opt/microml/VERSION) t04=$(microml --eval /opt/microml/examples/t04.ml)"',
      'echo "NODE=$(node --version)"',
      'echo "NPM=$(npm --version)"',
      'echo "BUN=$(bun --version)"',
      'echo "PI=$(which pi)"',
      'echo "CLAUDE=$(claude --version)"',
      'echo "T3CODE=$(t3 --version 2>&1 | head -n1)"',
      'echo "GFX=$(which eglinfo kmscube foot | tr "\\n" " ")"',
      'echo "TOOLS=$(which make tmux htop nano less tree file ssh | wc -l)" && which make tmux htop nano less tree file ssh >/dev/null',
      // What Forge relies on: the agents' non-interactive flags, and a commit.
      'claude --help | grep -q -- "--output-format"',
      'pi --help 2>&1 | grep -q -- "--mode"',
      'd=$(mktemp -d) && cd "$d" && git init -q && echo ok > a && git add a && git -c user.name=t -c user.email=t@t commit -qm t && echo "GIT_COMMIT=ok"',
      'printf "#include <stdio.h>\\nint main(){puts(\\"C=ok\\");}" > t.c && cc t.c -o t && ./t',
    ].join(" && "),
  ]);

  console.log(res.stdout);
  if (res.stderr) console.error(res.stderr);
  if (res.exitCode !== 0) {
    throw new Error(`Verification command exited with code ${res.exitCode}`);
  }
  console.log("[verify] All pre-installed tools verified inside unkernel.wasm!");
} finally {
  await vm.stop({ code: 0, reason: "verify-done" });
}
