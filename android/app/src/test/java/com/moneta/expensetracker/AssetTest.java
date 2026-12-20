package com.moneta.expensetracker;

import static org.junit.Assert.*;
import java.nio.file.Files;
import java.nio.file.Path;
import org.junit.Test;

public class AssetTest {
    @Test public void shipsOfflineClientAndProductionEndpoint() throws Exception {
        Path root = Path.of("src", "main", "assets");
        String config = Files.readString(root.resolve("capacitor.config.json"));
        assertFalse(config.contains("\"server\""));
        assertTrue(config.contains("com.moneta.expensetracker"));
        Path client = root.resolve("public");
        for (String name : new String[]{"index.html", "script.js", "finance.js", "logo.png", "eng.traineddata.gz"}) {
            assertTrue(name, Files.size(client.resolve(name)) > 0);
        }
        assertTrue(Files.readString(client.resolve("config.js")).contains("https://moneta-d4t.pages.dev"));
    }
}
