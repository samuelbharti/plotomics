// htmlwidgets binding for the track component. The bundled JS dependency
// (loaded first, see track.yaml) defines window.plotomics and registers the
// "track" factory; this binding hands htmlwidgets the renderValue/resize
// object built by the shared runtime.
HTMLWidgets.widget(window.plotomics.htmlwidget("track"));
