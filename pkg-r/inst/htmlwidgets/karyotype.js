// htmlwidgets binding for the karyotype component. The bundled JS
// dependency (loaded first, see karyotype.yaml) defines window.plotomics and
// registers the "karyotype" factory; this binding hands htmlwidgets the
// renderValue/resize object built by the shared runtime.
HTMLWidgets.widget(window.plotomics.htmlwidget("karyotype"));
