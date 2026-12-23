import apiFr from './api.fr';
import appFr from './app.fr';
import clientFr from './client.fr';
import commonFr from './common.fr';
import datesFr from './dates.fr';
import editorFr from './editor.fr';
import exportingFr from './exporting.fr';
import fanFr from './fan.fr';
import helpFr from './help.fr';
import inspectorFr from './inspector.fr';
import libraryFr from './library.fr';
import modelFr from './model.fr';
import opsFr from './ops.fr';
import relationsFr from './relations.fr';
import renderFr from './render.fr';
import serverFr from './server.fr';
import timelineFr from './timeline.fr';
import validateFr from './validate.fr';
import type en from './en';

const fr: Record<keyof typeof en, string> = {
  ...apiFr,
  ...appFr,
  ...clientFr,
  ...commonFr,
  ...datesFr,
  ...editorFr,
  ...exportingFr,
  ...fanFr,
  ...helpFr,
  ...inspectorFr,
  ...libraryFr,
  ...modelFr,
  ...opsFr,
  ...relationsFr,
  ...renderFr,
  ...serverFr,
  ...timelineFr,
  ...validateFr,
};

export default fr;
