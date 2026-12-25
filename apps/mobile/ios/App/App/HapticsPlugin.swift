import Capacitor
import UIKit

@objc(TakoHapticsPlugin)
public class TakoHapticsPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "TakoHapticsPlugin"
    public let jsName = "TakoHaptics"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "play", returnType: CAPPluginReturnNone),
    ]

    private lazy var light = UIImpactFeedbackGenerator(style: .light)
    private lazy var soft = UIImpactFeedbackGenerator(style: .soft)
    private lazy var medium = UIImpactFeedbackGenerator(style: .medium)
    private lazy var selection = UISelectionFeedbackGenerator()
    private lazy var notice = UINotificationFeedbackGenerator()

    @objc func play(_ call: CAPPluginCall) {
        let kind = call.getString("kind") ?? "light"
        DispatchQueue.main.async { [self] in
            switch kind {
            case "soft": soft.impactOccurred(intensity: 0.6); soft.prepare()
            case "medium": medium.impactOccurred(); medium.prepare()
            case "selection": selection.selectionChanged(); selection.prepare()
            case "success": notice.notificationOccurred(.success)
            case "error": notice.notificationOccurred(.warning)
            default: light.impactOccurred(intensity: 0.7); light.prepare()
            }
        }
    }
}
