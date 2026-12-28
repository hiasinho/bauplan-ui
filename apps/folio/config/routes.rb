Rails.application.routes.draw do
  root "estimates#index"

  resource :session, only: %i[new create destroy]
  resource :appearance, only: :update         # light or dark, kept in a cookie

  resources :estimates, only: %i[index show] do
    resource :worksheet, only: :create        # open this estimate for editing
    resource :decision, only: :create         # manager: approve or decline
    resource :recall, only: :create           # clerk: bring back to draft
  end

  resources :worksheets, only: %i[create show edit update destroy] do
    post :file, on: :member                   # save as draft, or send for approval
  end
end
