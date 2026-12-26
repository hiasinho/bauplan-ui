Rails.application.routes.draw do
  root "dashboard#show"
  resource :session, only: %i[new create destroy]
  resources :members, :tools, except: :destroy
  resources :loans, only: %i[index show new create] do
    member do
      get "return", action: :check_in, as: :return
      patch :close
    end
  end
  resources :repairs, only: %i[index show new create] do
    patch :complete, on: :member
  end
end
