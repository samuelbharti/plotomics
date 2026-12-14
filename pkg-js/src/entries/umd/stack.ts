import { registerComponent } from "../../lib/umd.js";
import { createUmdStack } from "../../lib/stack-host.js";

registerComponent("stack", createUmdStack);
