import { registerComponent } from "../../lib/umd.js";
import { createGenome } from "../../components/genome.js";

registerComponent("genome", createGenome);
