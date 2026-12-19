const express = require("express");
const cors = require("cors");
const { DatabaseSync } = require("node:sqlite");

const app = express();
const PORT = process.env.PORT || 5000;
app.use(cors());
app.use(express.json());

const db = new DatabaseSync("taskflow.db");

db.exec(`
    CREATE TABLE IF NOT EXISTS tasks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        text TEXT NOT NULL,
        completed INTEGER DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS completion_history (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        task_id INTEGER NOT NULL,
        date TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
    );
`);

function getDateKey(date = new Date()) {

    const year = date.getFullYear();

    const month =
        String(date.getMonth() + 1).padStart(2, "0");

    const day =
        String(date.getDate()).padStart(2, "0");

    return `${year}-${month}-${day}`;
}

function parseDate(dateKey) {
    return new Date(dateKey + "T00:00:00");
}

function addDays(date, days) {

    const result = new Date(date);

    result.setDate(
        result.getDate() + days
    );

    return result;
}

function addMonthsClamped(date, months) {

    const day = date.getDate();

    const result = new Date(
        date.getFullYear(),
        date.getMonth() + months,
        1
    );

    const lastDay =
        new Date(
            result.getFullYear(),
            result.getMonth() + 1,
            0
        ).getDate();

    result.setDate(
        Math.min(day, lastDay)
    );

    result.setHours(0, 0, 0, 0);

    return result;
}

function getAppStartDate() {

    const result =
        db.prepare(
            "SELECT value FROM settings WHERE key = ?"
        ).get("appStartDate");

    if (result) {
        return result.value;
    }

    const today =
        getDateKey();

    db.prepare(
        "INSERT INTO settings (key, value) VALUES (?, ?)"
    ).run("appStartDate", today);

    return today;
}

function checkNewDay() {

    const today =
        getDateKey();

    const result =
        db.prepare(
            "SELECT value FROM settings WHERE key = ?"
        ).get("lastTaskDate");

    if (!result) {

        db.prepare(
            "INSERT INTO settings (key, value) VALUES (?, ?)"
        ).run("lastTaskDate", today);

        return;
    }

    if (result.value !== today) {

        db.prepare(
            "UPDATE tasks SET completed = 0"
        ).run();

        db.prepare(
            "UPDATE settings SET value = ? WHERE key = ?"
        ).run(
            today,
            "lastTaskDate"
        );
    }
}

function getCurrentWeekStart(today) {

    const startDate =
        parseDate(
            getAppStartDate()
        );

    const currentDate =
        parseDate(
            getDateKey(today)
        );

    const difference =
        Math.floor(
            (currentDate - startDate) /
            (1000 * 60 * 60 * 24)
        );

    const periodNumber =
        Math.floor(
            difference / 7
        );

    return addDays(
        startDate,
        periodNumber * 7
    );
}

function getCurrentMonthStart(today) {

    const startDate =
        parseDate(
            getAppStartDate()
        );

    const currentDate =
        parseDate(
            getDateKey(today)
        );

    let monthDifference =
        (currentDate.getFullYear() -
            startDate.getFullYear()) * 12 +
        (
            currentDate.getMonth() -
            startDate.getMonth()
        );

    let periodStart =
        addMonthsClamped(
            startDate,
            monthDifference
        );

    if (periodStart > currentDate) {

        monthDifference--;

        periodStart =
            addMonthsClamped(
                startDate,
                monthDifference
            );
    }

    return periodStart;
}


app.get("/", (req, res) => {

    res.send(
        "TaskFlow Backend is running"
    );
});


app.get("/api/tasks", (req, res) => {

    try {

        checkNewDay();

        const tasks =
            db.prepare(
                "SELECT * FROM tasks ORDER BY id"
            ).all();

        res.json(
            tasks.map(task => ({
                id: task.id,
                text: task.text,
                completed:
                    Boolean(task.completed)
            }))
        );

    } catch (error) {

        res.status(500).json({
            message: "Failed to get tasks"
        });
    }
});


app.post("/api/tasks", (req, res) => {

    try {

        const text =
            String(
                req.body.text || ""
            ).trim();

        if (!text) {

            return res.status(400).json({
                message: "Task text is required"
            });
        }

        const result =
            db.prepare(
                "INSERT INTO tasks (text, completed) VALUES (?, 0)"
            ).run(text);

        const task =
            db.prepare(
                "SELECT * FROM tasks WHERE id = ?"
            ).get(
                Number(result.lastInsertRowid)
            );

        res.status(201).json({
            id: task.id,
            text: task.text,
            completed:
                Boolean(task.completed)
        });

    } catch (error) {

        res.status(500).json({
            message: "Failed to add task"
        });
    }
});


app.put("/api/tasks/:id", (req, res) => {

    try {

        const id =
            Number(req.params.id);

        const text =
            String(
                req.body.text || ""
            ).trim();

        if (!text) {

            return res.status(400).json({
                message: "Task text is required"
            });
        }

        const task =
            db.prepare(
                "SELECT * FROM tasks WHERE id = ?"
            ).get(id);

        if (!task) {

            return res.status(404).json({
                message: "Task not found"
            });
        }

        db.prepare(
            "UPDATE tasks SET text = ? WHERE id = ?"
        ).run(
            text,
            id
        );

        const updatedTask =
            db.prepare(
                "SELECT * FROM tasks WHERE id = ?"
            ).get(id);

        res.json({
            id: updatedTask.id,
            text: updatedTask.text,
            completed:
                Boolean(updatedTask.completed)
        });

    } catch (error) {

        res.status(500).json({
            message: "Failed to edit task"
        });
    }
});


app.delete("/api/tasks/:id", (req, res) => {

    try {

        const id =
            Number(req.params.id);

        const task =
            db.prepare(
                "SELECT * FROM tasks WHERE id = ?"
            ).get(id);

        if (!task) {

            return res.status(404).json({
                message: "Task not found"
            });
        }

        db.prepare(
            "DELETE FROM completion_history WHERE task_id = ?"
        ).run(id);

        db.prepare(
            "DELETE FROM tasks WHERE id = ?"
        ).run(id);

        res.json({
            message: "Task deleted"
        });

    } catch (error) {

        res.status(500).json({
            message: "Failed to delete task"
        });
    }
});


app.put("/api/tasks/:id/toggle", (req, res) => {

    try {

        checkNewDay();

        const id =
            Number(req.params.id);

        const task =
            db.prepare(
                "SELECT * FROM tasks WHERE id = ?"
            ).get(id);

        if (!task) {

            return res.status(404).json({
                message: "Task not found"
            });
        }

        const today =
            getDateKey();

        if (task.completed === 0) {

            db.prepare(
                "UPDATE tasks SET completed = 1 WHERE id = ?"
            ).run(id);

            db.prepare(
                "INSERT INTO completion_history (task_id, date) VALUES (?, ?)"
            ).run(
                id,
                today
            );

        } else {

            db.prepare(
                "UPDATE tasks SET completed = 0 WHERE id = ?"
            ).run(id);

            db.prepare(
                "DELETE FROM completion_history WHERE task_id = ? AND date = ?"
            ).run(
                id,
                today
            );
        }

        const updatedTask =
            db.prepare(
                "SELECT * FROM tasks WHERE id = ?"
            ).get(id);

        res.json({
            id: updatedTask.id,
            text: updatedTask.text,
            completed:
                Boolean(updatedTask.completed)
        });

    } catch (error) {

        res.status(500).json({
            message: "Failed to toggle task"
        });
    }
});


app.get("/api/stats", (req, res) => {

    try {

        checkNewDay();

        const today =
            new Date();

        const todayKey =
            getDateKey(today);

        const startOfWeek =
            getCurrentWeekStart(today);

        const endOfWeek =
            addDays(
                startOfWeek,
                6
            );

        endOfWeek.setHours(
            23,
            59,
            59,
            999
        );

        const startOfMonth =
            getCurrentMonthStart(today);

        const endOfMonth =
            new Date(
                addMonthsClamped(
                    startOfMonth,
                    1
                )
            );

        endOfMonth.setDate(
            endOfMonth.getDate() - 1
        );

        endOfMonth.setHours(
            23,
            59,
            59,
            999
        );


        const totalResult =
            db.prepare(
                "SELECT COUNT(*) AS count FROM completion_history"
            ).get();

        const todayResult =
            db.prepare(
                "SELECT COUNT(*) AS count FROM completion_history WHERE date = ?"
            ).get(
                todayKey
            );

        const weekDates =
            db.prepare(
                "SELECT date FROM completion_history"
            ).all();

        let weekStars = 0;
        let monthStars = 0;

        weekDates.forEach(
            function(row) {

                const completedDate =
                    parseDate(row.date);

                if (
                    completedDate >= startOfWeek &&
                    completedDate <= endOfWeek
                ) {
                    weekStars++;
                }

                if (
                    completedDate >= startOfMonth &&
                    completedDate <= endOfMonth
                ) {
                    monthStars++;
                }

            }
        );


        res.json({

            totalStars:
                totalResult.count,

            todayStars:
                todayResult.count,

            weekStars:
                weekStars,

            monthStars:
                monthStars,

            appStartDate:
                getAppStartDate()
        });

    } catch (error) {

        res.status(500).json({
            message: "Failed to get statistics"
        });
    }
});


getAppStartDate();

checkNewDay();


app.listen(PORT, () => {

    console.log(
        `Server running on http://localhost:${PORT}`
    );

});