package app.palimpsesto;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.os.Bundle;

/**
 * Planta do dia: o resultado de humor de hoje (a mesma regra do calendário), desenhado com
 * as plantas da escala. Sem registro hoje, só o vaso com terra — ausência não é humor ruim.
 * Com PIN ativado no app, mostra só o vaso: o humor não aparece na tela inicial.
 * A atualização periódica de 30 min só serve para a virada do dia e o modo escuro.
 */
public class PlantWidgetProvider extends AppWidgetProvider {
    @Override
    public void onUpdate(Context c, AppWidgetManager m, int[] ids) {
        for (int id : ids) m.updateAppWidget(id, WidgetRenderer.plant(c, m.getAppWidgetOptions(id)));
    }

    @Override
    public void onAppWidgetOptionsChanged(Context c, AppWidgetManager m, int id, Bundle options) {
        m.updateAppWidget(id, WidgetRenderer.plant(c, options));
    }

    static void updateAll(Context c) {
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        int[] ids = m.getAppWidgetIds(new ComponentName(c, PlantWidgetProvider.class));
        for (int id : ids) m.updateAppWidget(id, WidgetRenderer.plant(c, m.getAppWidgetOptions(id)));
    }
}
