import streamDeck, { LogLevel } from "@elgato/streamdeck";
import { DualCost } from "./actions/dual-cost";
import { SingleCost } from "./actions/single-cost";

streamDeck.logger.setLevel(LogLevel.INFO);

streamDeck.actions.registerAction(new SingleCost());
streamDeck.actions.registerAction(new DualCost());

streamDeck.connect();
