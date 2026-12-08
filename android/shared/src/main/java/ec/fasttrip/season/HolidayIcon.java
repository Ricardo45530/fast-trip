package ec.fasttrip.season;

import java.time.LocalDate;

enum HolidayIcon {
    Standard, Christmas, NewYear, Carnival, GoodFriday, LaborDay, Pichincha,
    GuayaquilFoundation, EcuadorIndependence, GuayaquilIndependence, AllSouls, CuencaIndependence;

    static HolidayIcon forDate(LocalDate date) {
        int month = date.getMonthValue();
        int day = date.getDayOfMonth();
        if ((month == 11 && day >= 25) || (month == 12 && day <= 25)) return Christmas;
        if ((month == 12 && day >= 26) || (month == 1 && day <= 6)) return NewYear;
        if (month == 7 && day == 25) return GuayaquilFoundation;
        if (month == 10 && day == 9) return GuayaquilIndependence;
        int year = date.getYear();
        if (observed(LocalDate.of(year, 5, 1)).equals(date)) return LaborDay;
        if (observed(LocalDate.of(year, 5, 24)).equals(date)) return Pichincha;
        if (observed(LocalDate.of(year, 8, 10)).equals(date)) return EcuadorIndependence;

        LocalDate allSouls = LocalDate.of(year, 11, 2);
        LocalDate cuenca = allSouls.plusDays(1);
        // Ecuador observes these consecutive holidays as a pair.
        switch (allSouls.getDayOfWeek()) {
            case TUESDAY -> cuenca = allSouls.minusDays(1);
            case WEDNESDAY, SUNDAY -> allSouls = allSouls.plusDays(2);
            case FRIDAY -> cuenca = allSouls.minusDays(1);
            case SATURDAY -> {
                allSouls = allSouls.minusDays(1);
                cuenca = cuenca.plusDays(1);
            }
            default -> { }
        }
        if (date.equals(allSouls)) return AllSouls;
        if (date.equals(cuenca)) return CuencaIndependence;

        // Meeus/Jones/Butcher Gregorian Easter calculation.
        LocalDate easter = easterSunday(year);
        long daysBeforeEaster = easter.toEpochDay() - date.toEpochDay();
        if (daysBeforeEaster == 48 || daysBeforeEaster == 47) return Carnival;
        return daysBeforeEaster == 2 ? GoodFriday : Standard;
    }

    private static LocalDate observed(LocalDate nominal) {
        return switch (nominal.getDayOfWeek()) {
            case TUESDAY, SATURDAY -> nominal.minusDays(1);
            case WEDNESDAY -> nominal.plusDays(2);
            case THURSDAY, SUNDAY -> nominal.plusDays(1);
            default -> nominal;
        };
    }

    private static LocalDate easterSunday(int year) {
        int goldenNumber = year % 19;
        int century = year / 100;
        int yearWithinCentury = year % 100;
        int moonCorrection = (century + 8) / 25;
        int epact = (19 * goldenNumber + century - century / 4
                - (century - moonCorrection + 1) / 3 + 15) % 30;
        int weekdayCorrection = (32 + 2 * (century % 4) + 2 * (yearWithinCentury / 4)
                - epact - yearWithinCentury % 4) % 7;
        int exception = (goldenNumber + 11 * epact + 22 * weekdayCorrection) / 451;
        int date = epact + weekdayCorrection - 7 * exception + 114;
        return LocalDate.of(year, date / 31, date % 31 + 1);
    }
}
