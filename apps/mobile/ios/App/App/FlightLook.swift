import CoreGraphics

struct FlightLook<Color, Insets> {
    var ground: Color
    var ink: Color
    var pad: Insets
    var radius: CGFloat

    static func seeded(_ last: FlightLook?, ground: Color?, ink: Color?, pad: Insets, radius: CGFloat) -> FlightLook? {
        guard let ground, let ink else { return last }
        return FlightLook(ground: ground, ink: ink, pad: last?.pad ?? pad, radius: last?.radius ?? radius)
    }
}
