// htmlwidgets binding for the genome component. The bundled JS dependency
// (loaded first, see genome.yaml) defines window.plotomics and registers the
// "genome" factory; this binding hands htmlwidgets the renderValue/resize
// object built by the shared runtime.
HTMLWidgets.widget(window.plotomics.htmlwidget("genome"));
