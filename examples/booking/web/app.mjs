import * as booking from "./booking.mjs";
import { start } from "./host/app.mjs";

start(document.querySelector("#app"), booking);
