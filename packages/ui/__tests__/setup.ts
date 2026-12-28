import { afterEach } from "bun:test";
import { cleanup } from "@testing-library/react";

// Testing Library only cleans up by itself when `afterEach` is already a
// global at the moment it loads, which a preload can't rely on.
afterEach(cleanup);
